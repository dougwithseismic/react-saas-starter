/*
 * Admin → Events' pieces (PRD 147, part A), moved from Admin → Community →
 * Events (PRD 102, part B): who registered or answered and who came,
 * making the replay a lesson, and cancelling or deleting one date of a
 * series or it and the ones after it.
 */
import {
  type AdminCommunityEvent,
  type AdminCommunityEvents,
  type AttendeeFilters,
  attendeeMatches,
  communityEventLimits,
  doorPaymentLabels,
  type EventChangeScope,
  eventChangeScopeLabels,
  eventChangeScopes,
  eventClock,
  eventShortDay,
  isPublicAudience,
  type RsvpState,
  rsvpLabels,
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
  CheckboxField,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  Field,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Images } from "lucide-react";
import { useId, useState } from "react";
import { Loading, QueryError } from "../../../components/query-state";
import { ExportLink } from "../../admin/export-link";
import {
  adminEvents,
  adminEventsOptions,
  attendeesOptions,
  eventKey,
  eventsOptions,
} from "../../community/queries";
import { MediaPicker } from "../../media/picker";
import { adminTicketsOptions, eventsKey } from "../queries";

export const selectClass =
  "h-7.5 w-full min-w-0 rounded-md border border-transparent bg-input px-[5px] text-(--fr-input-text) outline-none focus:border-(--fr-input-border-active)";

/** Admin's list, and what visitors and members read. */
export function useRefreshEvents() {
  const client = useQueryClient();
  return () =>
    Promise.all(
      [
        adminEventsOptions.queryKey,
        eventsOptions.queryKey,
        eventKey,
        eventsKey,
      ].map((queryKey) => client.invalidateQueries({ queryKey })),
    );
}

const statusLabels: Record<AdminCommunityEvent["status"], string> = {
  upcoming: "Upcoming",
  live: "On now",
  ended: "Ended",
  cancelled: "Cancelled",
};
export const statusOf = (event: AdminCommunityEvent) =>
  event.published ? statusLabels[event.status] : "Draft";

export function EventStatusBadge({ event }: { event: AdminCommunityEvent }) {
  const on =
    event.published && (event.status === "upcoming" || event.status === "live");
  return (
    <Badge variant={!event.published ? "neutral" : on ? "success" : "neutral"}>
      {statusOf(event)}
    </Badge>
  );
}

/** A choice of which of a series' dates: this one, or it and the rest. */
export function ScopeChoice({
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

export function RecordingField({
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

/* Who registered or answered --------------------------------------------- */

const rsvpStateLabels: Record<RsvpState, string> = {
  ...rsvpLabels,
  waitlist: "Waitlist",
};

/** Who registered (a public event) or answered (a space's), and who came. */
/**
 * Who registered, answered or holds a ticket. On the People tab (part C1)
 * it filters by name, email or door code, by tier and by who's in, the
 * filters kept in the address, and exports what's shown as CSV; a ticket
 * shows when its holder came in and who let them, and a door sale says so.
 */
export function Attendees({
  event,
  filters,
  onFilters,
}: {
  event: AdminCommunityEvent;
  filters?: AttendeeFilters;
  onFilters?: (next: AttendeeFilters) => void;
}) {
  const ids = { q: useId(), tier: useId(), came: useId() };
  const list = useQuery(attendeesOptions(event.id));
  const everyone = list.data?.attendees ?? [];
  const going = everyone.filter((person) => person.rsvp === "going");
  const came = everyone.filter((person) => person.came).length;
  const open = isPublicAudience(event.audience);
  const shown = filters
    ? everyone.filter((person) => attendeeMatches(person, filters))
    : everyone;
  const tiers = [
    ...new Set(
      everyone.flatMap((person) => (person.ticket ? [person.ticket.tier] : [])),
    ),
  ];
  const filtering = !!(filters?.q || filters?.tier || filters?.in);
  const exportQuery = new URLSearchParams(
    Object.entries(filters ?? {}).filter(
      (entry): entry is [string, string] => !!entry[1],
    ),
  ).toString();
  const clock = (at: string) =>
    `${eventShortDay(at, event.timeZone)}, ${eventClock(at, event.timeZone)}`;
  if (list.isError)
    return <QueryError error={list.error} retry={() => list.refetch()} />;
  if (list.isPending) return <Loading />;
  if (everyone.length === 0)
    return (
      <p className="text-muted-foreground">
        {open ? "No one has registered yet." : "No one has answered yet."}
      </p>
    );
  return (
    <div className="grid gap-3">
      <p className="text-muted-foreground">
        {going.length} going
        {event.capacity !== null && ` of ${event.capacity} places`}
        {event.waitlist ? ` · ${event.waitlist} on the waitlist` : ""}
        {placeIsOnlineEvent(event)
          ? ` · ${came === 1 ? "1 came" : `${came} came`} to the live room`
          : came
            ? ` · ${came} in`
            : ""}
      </p>
      {filters && onFilters && (
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Find" htmlFor={ids.q} className="min-w-48 flex-1">
            <Input
              id={ids.q}
              type="search"
              placeholder="Name, email or door code"
              defaultValue={filters.q ?? ""}
              onChange={(change) =>
                onFilters({ ...filters, q: change.target.value || undefined })
              }
            />
          </Field>
          {tiers.length > 0 && (
            <Field label="Ticket" htmlFor={ids.tier} className="w-40">
              <Select
                value={filters.tier ?? "all"}
                onValueChange={(value) =>
                  onFilters({
                    ...filters,
                    tier: value === "all" ? undefined : value,
                  })
                }
              >
                <SelectTrigger id={ids.tier}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Every ticket</SelectItem>
                  {tiers.map((tier) => (
                    <SelectItem key={tier} value={tier}>
                      {tier}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          )}
          <Field label="Came" htmlFor={ids.came} className="w-36">
            <Select
              value={filters.in ?? "all"}
              onValueChange={(value) =>
                onFilters({
                  ...filters,
                  in: value === "yes" || value === "no" ? value : undefined,
                })
              }
            >
              <SelectTrigger id={ids.came}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Everyone</SelectItem>
                <SelectItem value="yes">In</SelectItem>
                <SelectItem value="no">Not in yet</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          <ExportLink
            href={`/api/admin/community/events/${encodeURIComponent(event.id)}/attendees.csv${exportQuery ? `?${exportQuery}` : ""}`}
          >
            <Download />
            Export CSV
          </ExportLink>
        </div>
      )}
      {filtering && (
        <p className="text-muted-foreground" data-testid="attendees-shown">
          {shown.length === 1 ? "1 shown" : `${shown.length} shown`}
        </p>
      )}
      <ul className="grid divide-y divide-(--fr-panel-divider)">
        {shown.map((person) => (
          <li
            key={
              person.ticket?.id ??
              person.registrationId ??
              person.userId ??
              person.email
            }
            className="flex flex-wrap items-center justify-between gap-2 py-2"
          >
            <span className="grid min-w-0">
              <span className="truncate font-[550] text-foreground">
                {person.name}
              </span>
              <span className="truncate text-muted-foreground">
                {person.email}
              </span>
              {person.ticket?.answers.length ? (
                <span className="text-muted-foreground" data-testid="answers">
                  {person.ticket.answers
                    .map((answer) => `${answer.label}: ${answer.value}`)
                    .join(" · ")}
                </span>
              ) : null}
              {person.ticket?.checkedInAt && (
                <span className="text-muted-foreground" data-testid="came">
                  In {clock(person.ticket.checkedInAt)}
                  {person.ticket.checkedInBy &&
                    `, let in by ${person.ticket.checkedInBy}`}
                </span>
              )}
              {person.feedback && (
                <span className="text-muted-foreground" data-testid="said">
                  Said {person.feedback.score} of 5
                  {person.feedback.comment && `: “${person.feedback.comment}”`}
                </span>
              )}
            </span>
            <span className="flex flex-wrap gap-1.5">
              {person.ticket && (
                <Badge
                  variant="neutral"
                  title={`Door code ${person.ticket.code}`}
                >
                  {person.ticket.tier}
                </Badge>
              )}
              {person.ticket?.door && (
                <Badge variant="neutral">
                  Door sale · {doorPaymentLabels[person.ticket.door]}
                </Badge>
              )}
              {person.registrationId && !person.userId && (
                <Badge variant="neutral">No account</Badge>
              )}
              {person.newsletter && <Badge variant="neutral">Newsletter</Badge>}
              {person.came && (
                <Badge variant={person.ticket ? "success" : "tint"}>
                  {person.ticket ? "In" : "Came"}
                </Badge>
              )}
              {person.rsvp ? (
                <Badge variant={person.rsvp === "going" ? "tint" : "neutral"}>
                  {rsvpStateLabels[person.rsvp]}
                </Badge>
              ) : (
                <Badge variant="neutral">No answer</Badge>
              )}
            </span>
          </li>
        ))}
      </ul>
      {filtering && shown.length === 0 && (
        <p className="text-muted-foreground">Nobody matches these filters.</p>
      )}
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
    </div>
  );
}

const placeIsOnlineEvent = (event: AdminCommunityEvent) =>
  event.place === "online" || event.place === "hybrid";

/* The replay --------------------------------------------------------------- */

export function ReplayDialog({
  data,
  event,
  onClose,
}: {
  data: AdminCommunityEvents;
  event: AdminCommunityEvent | null;
  onClose: () => void;
}) {
  const refresh = useRefreshEvents();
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
                <Select
                  value={courseId || undefined}
                  onValueChange={(value) => {
                    setCourseId(value);
                    setModuleId(
                      courses.find((each) => each.id === value)?.modules[0]
                        ?.id ?? "",
                    );
                  }}
                >
                  <SelectTrigger id={ids.course} className="w-full min-w-0">
                    <SelectValue placeholder="Pick a course" />
                  </SelectTrigger>
                  <SelectContent>
                    {courses.map((each) => (
                      <SelectItem key={each.id} value={each.id}>
                        {each.title}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Module" htmlFor={ids.module}>
                <Select
                  value={moduleId || undefined}
                  onValueChange={setModuleId}
                >
                  <SelectTrigger id={ids.module} className="w-full min-w-0">
                    <SelectValue placeholder="Pick a module" />
                  </SelectTrigger>
                  <SelectContent>
                    {course?.modules.map((each) => (
                      <SelectItem key={each.id} value={each.id}>
                        {each.title}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </>
          )}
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

/* Cancel and delete ---------------------------------------------------------- */

export type Confirm = {
  kind: "cancel" | "delete";
  event: AdminCommunityEvent;
  applyTo: EventChangeScope;
  /** Cancelling: refund every paid ticket order too (PRD 147, part B2b). */
  refundTickets?: boolean;
};

/** What a cancellation or a deletion does, for its confirmation. */
export function confirmText({ kind, event, applyTo }: Confirm) {
  const rest = !!event.series && applyTo === "following";
  const told = isPublicAudience(event.audience)
    ? "everyone who registered is emailed"
    : "everyone who answered is told in the bell and by email";
  if (kind === "cancel")
    return rest
      ? `This date and the ones after it stay listed as cancelled, registration closes, the series makes no more dates, and ${told}.`
      : `It stays listed as cancelled, registration closes, and ${told}.`;
  return rest
    ? "This date and the ones after it go, with who registered or answered, and the series makes no more dates. If people registered for one still to come, cancel it first so they're told."
    : "It goes, with who registered or answered. If people registered and it's still to come, cancel it first so they're told.";
}

/** The confirmation for a cancellation or a deletion, and what it does. */
export function ConfirmDialog({
  confirming,
  onChange,
  onDone,
}: {
  confirming: Confirm | null;
  onChange: (next: Confirm | null) => void;
  /** After it's done: a deleted event's page goes back to the list. */
  onDone?: (done: Confirm) => void;
}) {
  const refresh = useRefreshEvents();
  // An event that sells tickets: its holders are told, and may be refunded.
  const cancelling =
    confirming?.kind === "cancel" && isPublicAudience(confirming.event.audience)
      ? confirming.event
      : null;
  const tickets = useQuery({
    ...adminTicketsOptions(cancelling?.id ?? ""),
    enabled: !!cancelling,
  });
  const sells = !!cancelling && (tickets.data?.tiers.length ?? 0) > 0;
  const act = useMutation({
    mutationFn: async ({ kind, event, applyTo, refundTickets }: Confirm) => {
      if (kind === "cancel")
        await adminEvents.cancel(event.id, applyTo, refundTickets);
      else await adminEvents.remove(event.id, applyTo);
    },
    onSuccess: (_result, done) => {
      void refresh();
      toast.success(
        `${done.kind === "cancel" ? "Cancelled" : "Deleted"} ${done.applyTo === "following" ? "this date and the ones after it" : "the event"}`,
      );
      onDone?.(done);
    },
    onError: (failure) => toast.error(failure.message),
  });
  return (
    <AlertDialog
      open={!!confirming}
      onOpenChange={(open) => !open && onChange(null)}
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
            onChange={(applyTo) => onChange({ ...confirming, applyTo })}
          />
        )}
        <AlertDialogDescription>
          {confirming && confirmText(confirming)}
          {sells && " Everyone holding a ticket is emailed too."}
        </AlertDialogDescription>
        {sells && confirming && (
          <CheckboxField
            label="Refund every ticket in full"
            description="Stripe refunds each paid order, booking fees included, and each buyer is emailed. You can also do it later from the Tickets tab."
            checked={!!confirming.refundTickets}
            onCheckedChange={(checked) =>
              onChange({ ...confirming, refundTickets: checked === true })
            }
          />
        )}
        <div className="flex justify-end gap-2.5">
          <AlertDialogCancel>Keep it</AlertDialogCancel>
          <AlertDialogAction
            onClick={() => {
              if (confirming) act.mutate(confirming);
              onChange(null);
            }}
          >
            {confirming?.kind === "cancel" ? "Cancel the event" : "Delete"}
          </AlertDialogAction>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}
