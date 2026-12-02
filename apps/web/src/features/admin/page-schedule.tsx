/*
 * Scheduled publishing (PRD 81, part B): a page publishes or unpublishes at
 * a time an admin picks, as that admin, with the draft as it is then. Set
 * from the editor's publish menu and from Admin → Pages; the server checks
 * every minute.
 */
import {
  type PageSchedule,
  type PageScheduleAction,
  type PageScheduleInput,
  type PageSchedules,
  pageScheduleSchema,
  scheduleProblem,
} from "@repo/contracts";
import {
  Alert,
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  Input,
  Label,
  PanelSection,
  Skeleton,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, CalendarX2, TriangleAlert } from "lucide-react";
import { type FormEvent, useId, useState } from "react";
import { QueryError } from "../../components/query-state";
import { post, remove } from "../../lib/api";
import { relativeTime } from "../account/shared";
import { plural } from "../experiments/queries";
import { fromLocalInput, toLocalInput } from "../experiments/schedule";
import { pageScheduleOptions, pageSchedulePath, pagesOptions } from "./queries";

const hour = 36e5;
const day = 24 * hour;

const months = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
const pad = (value: number) => String(value).padStart(2, "0");

/**
 * "3 Dec, 09:00" in the browser's zone, with the year when it isn't this
 * one. Spelled out, so every browser writes it the same.
 */
export function scheduleWhen(iso: string) {
  const date = new Date(iso);
  const year =
    date.getFullYear() !== new Date().getFullYear()
      ? ` ${date.getFullYear()}`
      : "";
  return `${date.getDate()} ${months[date.getMonth()]}${year}, ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

const verbs = {
  publish: { will: "Publishes", noun: "publish" },
  unpublish: { will: "Unpublishes", noun: "unpublish" },
} as const;

/** "Publishes 3 Dec, 09:00", or that it didn't run. */
export function scheduleSummary(schedule: PageSchedule) {
  return schedule.failedAt
    ? `Scheduled ${verbs[schedule.action].noun} didn't run`
    : `${verbs[schedule.action].will} ${scheduleWhen(schedule.at)}`;
}

/** The schedule to show first: a failed one, else the sooner. */
export function firstSchedule(schedules: PageSchedules | undefined) {
  const all = [schedules?.publish, schedules?.unpublish].filter(
    (item): item is PageSchedule => !!item,
  );
  return (
    all.find((item) => item.failedAt) ??
    all.sort((a, b) => Date.parse(a.at) - Date.parse(b.at))[0] ??
    null
  );
}

/** A page's schedule, and setting and cancelling it. */
export function usePageSchedule(pageId: string, enabled = true) {
  const queryClient = useQueryClient();
  const options = pageScheduleOptions(pageId);
  const query = useQuery({ ...options, enabled });
  const update = (action: PageScheduleAction, value: PageSchedule | null) => {
    queryClient.setQueryData(
      options.queryKey,
      (current) =>
        current && {
          ...current,
          [action]: value,
        },
    );
    // The pages list shows the schedule beside the page's status.
    void queryClient.invalidateQueries({
      queryKey: pagesOptions.queryKey,
      exact: true,
    });
    void queryClient.invalidateQueries({ queryKey: options.queryKey });
  };
  const set = useMutation({
    mutationFn: (input: PageScheduleInput) =>
      post(pageSchedulePath(pageId), pageScheduleSchema, input, "PUT"),
    onSuccess: (saved) => update(saved.action, saved),
  });
  const cancel = useMutation({
    mutationFn: (action: PageScheduleAction) =>
      remove(`${pageSchedulePath(pageId)}/${action}`),
    onSuccess: (_, action) => update(action, null),
    // Already gone (it ran, or another admin cancelled it): show what's
    // there now.
    onError: () => {
      void queryClient.invalidateQueries({ queryKey: options.queryKey });
      void queryClient.invalidateQueries({
        queryKey: pagesOptions.queryKey,
        exact: true,
      });
    },
  });
  return { query, set, cancel };
}

const nextHour = (from = Date.now()) =>
  new Date(Math.ceil((from + 60_000) / hour) * hour);

/** Today at nine, `days` from now, in the browser's zone. */
function atNine(days: number) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  date.setHours(9, 0, 0, 0);
  return date;
}

const fiveMinutes = 5 * 60_000;

function quickTimes() {
  const today = new Date().getDay();
  // Next Monday, a week on when today is Monday, and never tomorrow (the
  // chip before it).
  const toMonday = ((8 - today) % 7 || 7) + (today === 0 ? 7 : 0);
  return [
    {
      label: "In an hour",
      at: new Date(Math.ceil((Date.now() + hour) / fiveMinutes) * fiveMinutes),
    },
    { label: "Tomorrow, 09:00", at: atNine(1) },
    { label: "Monday, 09:00", at: atNine(toMonday) },
  ];
}

function zoneName() {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const offset = new Intl.DateTimeFormat("en-GB", {
      timeZoneName: "short",
    })
      .formatToParts(new Date())
      .find((part) => part.type === "timeZoneName")?.value;
    return offset && offset !== zone ? `${zone} (${offset})` : zone;
  } catch {
    return "your time zone";
  }
}

/** What the dialog's first time is: the schedule's, else a sensible one. */
function startingTime(
  action: PageScheduleAction,
  schedules: PageSchedules | undefined,
) {
  const current = schedules?.[action];
  if (current && !current.failedAt) return current.at;
  const publishAt = schedules?.publish?.failedAt
    ? null
    : schedules?.publish?.at;
  // An unpublish after a scheduled publish starts a day after it.
  if (action === "unpublish" && publishAt)
    return nextHour(Date.parse(publishAt) + day - hour).toISOString();
  return nextHour().toISOString();
}

function ScheduleForm({
  pageId,
  action,
  live,
  schedules,
  components,
  onDone,
  beforeSave,
}: {
  pageId: string;
  action: PageScheduleAction;
  live: boolean;
  schedules: PageSchedules | undefined;
  components?: string[];
  onDone: () => void;
  beforeSave?: () => Promise<void>;
}) {
  const id = useId();
  const { set, cancel } = usePageSchedule(pageId);
  const current = schedules?.[action] ?? null;
  const [value, setValue] = useState(() =>
    toLocalInput(startingTime(action, schedules)),
  );
  const [touched, setTouched] = useState(false);
  const at = fromLocalInput(value);
  const pending = (item: PageSchedule | null | undefined) =>
    item && !item.failedAt ? item.at : null;
  const problem = scheduleProblem(
    { action, at: at ?? "" },
    {
      live,
      publishAt: pending(schedules?.publish),
      unpublishAt: pending(schedules?.unpublish),
    },
  );
  const failed = !!current?.failedAt;
  const verb = verbs[action];
  async function submit(event: FormEvent) {
    event.preventDefault();
    setTouched(true);
    if (problem || !at) return;
    try {
      await beforeSave?.();
    } catch {
      /* The schedule publishes whatever is saved at the time. */
    }
    set.mutate(
      { action, at, ...(components ? { components } : {}) },
      {
        onSuccess: (saved) => {
          toast.success(scheduleSummary(saved));
          onDone();
        },
      },
    );
  }
  const error =
    (touched && problem) || set.error?.message || cancel.error?.message;
  return (
    <form onSubmit={submit} className="grid gap-4" noValidate>
      <div className="grid gap-1 pr-6">
        <DialogTitle>
          {failed
            ? `Try the ${verb.noun} again`
            : current
              ? `Change the scheduled ${verb.noun}`
              : `Schedule ${verb.noun}`}
        </DialogTitle>
        <DialogDescription>
          {action === "publish"
            ? `The page goes live at this time with its draft as it is then, so edits you make before it are included${
                components?.length
                  ? `, and ${plural(components.length, "component")} ${components.length === 1 ? "goes" : "go"} live with it`
                  : ""
              }. Publishing by hand before then cancels it.${
                !components && current?.components.length
                  ? ` Saved here it publishes the page alone, without the ${plural(current.components.length, "component")} chosen in the editor; schedule it from the editor to keep ${current.components.length === 1 ? "it" : "them"}.`
                  : ""
              }`
            : "The page comes down at this time. Visitors to its address get the not found page. Unpublishing by hand before then cancels it."}
        </DialogDescription>
      </div>
      {failed && current?.failure && (
        <Alert tone="warning" title="It didn't run">
          {current.failure}
        </Alert>
      )}
      <div className="grid gap-2">
        <Label htmlFor={`${id}-at`}>Date and time</Label>
        <fieldset className="m-0 flex flex-wrap gap-1.5 border-0 p-0">
          <legend className="sr-only">Quick times</legend>
          {quickTimes().map((quick) => {
            const local = toLocalInput(quick.at.toISOString());
            return (
              <button
                key={quick.label}
                type="button"
                aria-pressed={local === value}
                onClick={() => {
                  setValue(local);
                  setTouched(true);
                }}
                className="rounded-full border border-border px-2 py-0.5 text-muted-foreground tabular-nums outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-pressed:border-(--fr-input-border-active) aria-pressed:text-foreground"
              >
                {quick.label}
              </button>
            );
          })}
        </fieldset>
        <Input
          id={`${id}-at`}
          type="datetime-local"
          value={value}
          min={toLocalInput(new Date(Date.now() + 60_000).toISOString())}
          aria-invalid={!!error || undefined}
          aria-describedby={`${id}-hint`}
          onChange={(event) => setValue(event.target.value)}
          onBlur={() => setTouched(true)}
        />
        <p id={`${id}-hint`} className="text-(--fr-text-muted) leading-[1.6]">
          {at && !problem
            ? `${verb.will} ${scheduleWhen(at)}, ${relativeTime(at)}. `
            : ""}
          Times are in {zoneName()}.
        </p>
        {error && (
          <p role="alert" className="text-destructive leading-[1.6]">
            {error}
          </p>
        )}
      </div>
      <DialogFooter className="flex-wrap items-center">
        {current && (
          <Button
            variant="ghost"
            className="mr-auto text-destructive hover:text-destructive"
            loading={cancel.isPending}
            onClick={() =>
              cancel.mutate(action, {
                onSuccess: () => {
                  toast.success(
                    failed ? "Dismissed" : `Scheduled ${verb.noun} cancelled`,
                  );
                  onDone();
                },
              })
            }
          >
            {failed ? "Dismiss" : `Cancel ${verb.noun}`}
          </Button>
        )}
        <Button variant="secondary" onClick={onDone}>
          Close
        </Button>
        <Button type="submit" loading={set.isPending}>
          {failed ? "Try again" : current ? "Save" : `Schedule ${verb.noun}`}
        </Button>
      </DialogFooter>
    </form>
  );
}

/** Picks when the page publishes or unpublishes, or cancels it. */
export function ScheduleDialog({
  pageId,
  action,
  live,
  components,
  onClose,
  beforeSave,
}: {
  pageId: string;
  /** Which to schedule; null when the dialog is closed. */
  action: PageScheduleAction | null;
  /** Whether the page is published now. */
  live: boolean;
  /**
   * The components (PRD 78) a publish publishes with it, as the editor
   * asked. Left out, it publishes the page alone, dropping any a publish
   * moved had.
   */
  components?: string[];
  onClose: () => void;
  /** Saves the draft first, from the editor. */
  beforeSave?: () => Promise<void>;
}) {
  const { query } = usePageSchedule(pageId);
  return (
    <Dialog open={!!action} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="w-[min(420px,calc(100%-32px))]">
        {action &&
          (query.isPending ? (
            <Skeleton className="h-40" />
          ) : (
            <ScheduleForm
              pageId={pageId}
              action={action}
              live={live}
              schedules={query.data}
              components={components}
              onDone={onClose}
              beforeSave={beforeSave}
            />
          ))}
      </DialogContent>
    </Dialog>
  );
}

/** Whether an unpublish can be scheduled: the page is live or will be. */
export function canScheduleUnpublish(
  live: boolean,
  schedules: PageSchedules | undefined,
) {
  return live || !!(schedules?.publish && !schedules.publish.failedAt);
}

function ScheduleRow({
  schedule,
  readOnly,
  onChange,
  onCancel,
  cancelling,
}: {
  schedule: PageSchedule;
  readOnly: boolean;
  onChange: () => void;
  onCancel: () => void;
  cancelling: boolean;
}) {
  const failed = !!schedule.failedAt;
  const Icon = schedule.action === "publish" ? CalendarClock : CalendarX2;
  return (
    <li className="grid gap-1 rounded-md px-1.5 py-1.5">
      <span className="flex min-w-0 items-center gap-2">
        {failed ? (
          <TriangleAlert
            aria-hidden
            className="size-3 shrink-0 text-(--fr-warning)"
          />
        ) : (
          <Icon aria-hidden className="size-3 shrink-0 text-tint" />
        )}
        <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
          <span className="font-[550] text-foreground">
            {scheduleSummary(schedule)}
          </span>
          {!failed && (
            <span className="text-(--fr-text-muted)">
              {relativeTime(schedule.at)}
            </span>
          )}
        </span>
      </span>
      <span className="pl-5 text-muted-foreground leading-[1.5]">
        {failed
          ? (schedule.failure ?? "It was refused.")
          : schedule.action === "publish"
            ? `Publishes the draft as it is then${schedule.scheduledBy ? `, as ${schedule.scheduledBy.name}` : ""}.`
            : `Scheduled by ${schedule.scheduledBy?.name ?? "a former admin"}.`}
      </span>
      {!readOnly && (
        <span className="flex gap-1.5 pt-0.5 pl-4">
          <Button variant="ghost" size="sm" onClick={onChange}>
            {failed ? "Try again" : "Change"}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            loading={cancelling}
            onClick={onCancel}
          >
            {failed ? "Dismiss" : "Cancel"}
          </Button>
        </span>
      )}
    </li>
  );
}

/** Admin → Pages: the page's schedule, in the inspector. */
export function PageScheduleSection({
  pageId,
  live,
  readOnly,
}: {
  pageId: string;
  live: boolean;
  readOnly: boolean;
}) {
  const { query, cancel } = usePageSchedule(pageId);
  const [editing, setEditing] = useState<PageScheduleAction | null>(null);
  const schedules = query.data;
  const items = [schedules?.publish, schedules?.unpublish].filter(
    (item): item is PageSchedule => !!item,
  );
  const canPublish = !schedules?.publish;
  const canUnpublish =
    !schedules?.unpublish && canScheduleUnpublish(live, schedules);
  return (
    <PanelSection title="Schedule">
      <div className="grid gap-1 pl-1">
        {query.isPending ? (
          <Skeleton className="mx-1.5 h-10" />
        ) : query.isError ? (
          <QueryError error={query.error} retry={() => query.refetch()} />
        ) : (
          <>
            {items.length > 0 ? (
              <ul aria-label="Scheduled" className="m-0 grid list-none p-0">
                {items.map((item) => (
                  <ScheduleRow
                    key={item.action}
                    schedule={item}
                    readOnly={readOnly}
                    onChange={() => setEditing(item.action)}
                    cancelling={
                      cancel.isPending && cancel.variables === item.action
                    }
                    onCancel={() =>
                      cancel.mutate(item.action, {
                        onSuccess: () =>
                          toast.success(
                            item.failedAt
                              ? "Dismissed"
                              : `Scheduled ${verbs[item.action].noun} cancelled`,
                          ),
                      })
                    }
                  />
                ))}
              </ul>
            ) : (
              <p className="px-1.5 text-(--fr-text-muted) leading-[1.6]">
                {readOnly
                  ? "Nothing scheduled."
                  : "Publish or unpublish at a time you pick. It runs even when nobody's signed in."}
              </p>
            )}
            {cancel.error && (
              <p role="alert" className="px-1.5 text-destructive">
                {cancel.error.message}
              </p>
            )}
            {!readOnly && (canPublish || canUnpublish) && (
              <div className="flex flex-wrap gap-1.5 pt-1 pl-1.5">
                {canPublish && (
                  <Button
                    variant="secondary"
                    onClick={() => setEditing("publish")}
                  >
                    <CalendarClock />
                    Schedule publish
                  </Button>
                )}
                {canUnpublish && (
                  <Button
                    variant="secondary"
                    onClick={() => setEditing("unpublish")}
                  >
                    <CalendarX2 />
                    Schedule unpublish
                  </Button>
                )}
              </div>
            )}
          </>
        )}
      </div>
      <ScheduleDialog
        pageId={pageId}
        action={editing}
        live={live}
        onClose={() => setEditing(null)}
      />
    </PanelSection>
  );
}

/** Admin → Pages: the page's schedule beside its status in the list. */
export function ScheduleBadge({
  schedule,
}: {
  schedule: {
    publishAt: string | null;
    unpublishAt: string | null;
    failed: boolean;
  };
}) {
  if (schedule.failed)
    return (
      <Badge
        variant="warning"
        className="gap-1"
        title="A scheduled publish or unpublish didn't run"
      >
        <TriangleAlert aria-hidden className="size-3" />
        Schedule failed
      </Badge>
    );
  const publishFirst =
    schedule.publishAt &&
    (!schedule.unpublishAt ||
      Date.parse(schedule.publishAt) <= Date.parse(schedule.unpublishAt));
  const at = publishFirst ? schedule.publishAt : schedule.unpublishAt;
  if (!at) return null;
  const label = `${publishFirst ? "Publishes" : "Unpublishes"} ${scheduleWhen(at)}`;
  return (
    <Badge variant="outline" className="gap-1" title={label}>
      {publishFirst ? (
        <CalendarClock aria-hidden className="size-3" />
      ) : (
        <CalendarX2 aria-hidden className="size-3" />
      )}
      <span className="sr-only">
        {publishFirst ? "Publishes " : "Unpublishes "}
      </span>
      {scheduleWhen(at)}
    </Badge>
  );
}
