/*
 * Admin → Support → Settings (PRD 140): where the chat bubble shows, on the
 * public site and in the signed-in app, and (part B1) which of the site's
 * pages, what the panel says first and how soon it says you reply, office
 * hours, and the team's faces and help suggestions in the panel. Who gets
 * new conversations and the saved replies are PRD 143's (team-settings.tsx,
 * saved-replies.tsx).
 *
 * The switches save as they're flipped; a save that fails puts them back.
 * The rest is a form saved together, and a save sends only what changed.
 * The read-only demo sees it all, disabled.
 */
import {
  isReadOnly,
  overlayWeekdayLabels,
  type SupportHours,
  type SupportPages,
  type SupportReplyTime,
  type SupportSettings,
  type SupportSettingsInput,
  type SupportWeekday,
  supportDefaultGreeting,
  supportHoursSchema,
  supportLimits,
  supportReplyTimeLabels,
  supportReplyTimes,
  supportSettingsInputSchema,
  supportWeekdays,
} from "@repo/contracts";
import {
  Button,
  Checkbox,
  Field,
  Input,
  RadioCards,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SettingsCard,
  Switch,
  Textarea,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ChevronLeft, Plus, X } from "lucide-react";
import { type FormEvent, useId, useState } from "react";
import { Loading, QueryError } from "../../../components/query-state";
import { sessionOptions } from "../../auth/queries";
import { ownZone } from "../../community/event-time";
import { TimeZonePicker } from "../time-zone-picker";
import { AgentSettings } from "./agent-settings";
import { SupportImport } from "./import";
import {
  saveSupportSettings,
  settingsKey,
  supportSettingsOptions,
} from "./queries";
import { SavedReplies } from "./saved-replies";
import { TeamSettings } from "./team-settings";

/* The switches ---------------------------------------------------------- */

type Toggle = "siteChat" | "appChat" | "teamFaces" | "suggestions";

type SwitchCopy = {
  field: Toggle;
  label: string;
  help: string;
  on: string;
  off: string;
};

const whereSwitches: readonly SwitchCopy[] = [
  {
    field: "siteChat",
    label: "Chat on the site",
    help: "The bubble on your public pages",
    on: "Your public pages show the chat bubble",
    off: "Your public pages no longer show the chat bubble",
  },
  {
    field: "appChat",
    label: "Chat in the app",
    help: "The bubble in the signed-in app, and its Support page",
    on: "The signed-in app shows the chat bubble",
    off: "The signed-in app no longer shows the chat bubble",
  },
];

const panelSwitches: readonly SwitchCopy[] = [
  {
    field: "teamFaces",
    label: "Team faces",
    help: "Up to three of your admins' faces and first names at the top of the panel",
    on: "The panel shows your team's faces",
    off: "The panel no longer shows your team's faces",
  },
  {
    field: "suggestions",
    label: "Help suggestions",
    help: "As a visitor writes their first message, links to docs pages and answers that may answer it",
    on: "The panel suggests help as visitors write",
    off: "The panel no longer suggests help",
  },
];

function SettingSwitch({
  copy,
  checked,
  disabled,
  onChange,
}: {
  copy: SwitchCopy;
  checked: boolean;
  disabled: boolean;
  onChange: (on: boolean) => void;
}) {
  const id = useId();
  return (
    <div
      data-find={`support.${copy.field}`}
      className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-0.5"
    >
      <label htmlFor={id} className="text-foreground">
        {copy.label}
      </label>
      <Switch
        id={id}
        checked={checked}
        disabled={disabled}
        aria-describedby={`${id}-help`}
        onCheckedChange={onChange}
        className="row-span-2"
      />
      <p id={`${id}-help`} className="text-[12px] text-muted-foreground">
        {copy.help}
      </p>
    </div>
  );
}

function Switches({
  saved,
  readOnly,
}: {
  saved: SupportSettings;
  readOnly: boolean;
}) {
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: ({ input }: { input: SupportSettingsInput; said: string }) =>
      saveSupportSettings(input),
    // The switch moves at once; a save that fails moves it back.
    onMutate: async ({ input }) => {
      await client.cancelQueries({ queryKey: settingsKey });
      const before = client.getQueryData<SupportSettings>(settingsKey);
      client.setQueryData<SupportSettings>(settingsKey, (current) =>
        current ? { ...current, ...input } : current,
      );
      return { before };
    },
    onSuccess: (next, { said }) => {
      client.setQueryData(settingsKey, next);
      toast.success(said);
    },
    onError: (failure, { input }, context) => {
      const before = context?.before;
      if (before)
        client.setQueryData<SupportSettings>(settingsKey, (current) => {
          if (!current) return before;
          const back = { ...current };
          for (const key of Object.keys(input) as Toggle[])
            back[key] = before[key];
          return back;
        });
      toast.error(`Not saved: ${failure.message}`);
    },
  });
  const each = (copy: SwitchCopy) => (
    <SettingSwitch
      key={copy.field}
      copy={copy}
      checked={saved[copy.field]}
      disabled={readOnly || save.isPending}
      onChange={(on) =>
        save.mutate({
          input: { [copy.field]: on },
          said: on ? copy.on : copy.off,
        })
      }
    />
  );
  return (
    <>
      <SettingsCard
        title="Where the chat shows"
        description="Customers write to you from a chat bubble, and each conversation lands in Support. With both off, the bubble shows nowhere."
        className="gap-4"
      >
        {whereSwitches.map(each)}
      </SettingsCard>
      <SettingsCard title="In the panel" className="gap-4">
        {panelSwitches.map(each)}
      </SettingsCard>
    </>
  );
}

/* The form -------------------------------------------------------------- */

type Window = SupportHours["days"][number];

const windowSchema = supportHoursSchema.shape.days.element;

/** What turning office hours on starts from: weekdays, nine to five, in
 *  the time zone the admin's browser keeps. */
const startingHours = (): SupportHours => ({
  timezone: ownZone() || "UTC",
  days: supportWeekdays
    .slice(0, 5)
    .map((day) => ({ day, open: "09:00", close: "17:00" })),
});

/** A day at a time, each day's windows by when they open. */
function inOrder(days: readonly Window[]) {
  return [...days].sort(
    (a, b) =>
      supportWeekdays.indexOf(a.day) - supportWeekdays.indexOf(b.day) ||
      a.open.localeCompare(b.open),
  );
}

const minutesOf = (time: string) =>
  /^\d\d:\d\d$/.test(time)
    ? Number(time.slice(0, 2)) * 60 + Number(time.slice(3))
    : 0;
const timeOf = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
const lastMinute = 23 * 60 + 59;

/**
 * Later hours after a day's first window: from six in the evening, or when
 * the first closes if that's later, to eight or an hour on, within the
 * day. None when the first closes too late for any.
 */
function laterHours(first: Window): Window | null {
  const open = Math.max(minutesOf(first.close), 18 * 60);
  if (open >= lastMinute) return null;
  return {
    day: first.day,
    open: timeOf(open),
    close: timeOf(Math.min(Math.max(20 * 60, open + 60), lastMinute)),
  };
}

type Draft = {
  greeting: string;
  replyTime: SupportReplyTime;
  hoursOn: boolean;
  hours: SupportHours;
  mode: SupportPages["mode"];
  /** One path a line. */
  paths: string;
};

const draftOf = (saved: SupportSettings): Draft => ({
  greeting: saved.greeting,
  replyTime: saved.replyTime,
  hoursOn: !!saved.hours,
  hours: saved.hours
    ? { ...saved.hours, days: inOrder(saved.hours.days) }
    : startingHours(),
  mode: saved.pages.mode,
  paths: saved.pages.paths.join("\n"),
});

const linesOf = (text: string) =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

/** The form's settings as they'd be saved. "All pages" keeps no list. */
const valuesOf = (draft: Draft) => ({
  greeting: draft.greeting.trim(),
  replyTime: draft.replyTime,
  hours: draft.hoursOn
    ? { ...draft.hours, days: inOrder(draft.hours.days) }
    : null,
  pages: {
    mode: draft.mode,
    paths: draft.mode === "all" ? [] : linesOf(draft.paths),
  },
});

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

/** Only what differs from what's saved. */
function changesOf(
  values: ReturnType<typeof valuesOf>,
  saved: SupportSettings,
): SupportSettingsInput {
  const hours = saved.hours
    ? { ...saved.hours, days: inOrder(saved.hours.days) }
    : null;
  return {
    ...(values.greeting === saved.greeting
      ? {}
      : { greeting: values.greeting }),
    ...(values.replyTime === saved.replyTime
      ? {}
      : { replyTime: values.replyTime }),
    ...(same(values.hours, hours) ? {} : { hours: values.hours }),
    ...(same(values.pages, saved.pages) ? {} : { pages: values.pages }),
  };
}

const pageModes = [
  {
    value: "all",
    label: "All pages",
    description: "Every page of the site",
  },
  {
    value: "only",
    label: "Only these",
    description: "Just the pages listed",
  },
  {
    value: "except",
    label: "All but these",
    description: "Every page but those listed",
  },
] as const;

function DayHours({
  day,
  windows,
  disabled,
  onChange,
}: {
  day: SupportWeekday;
  /** That day's windows: the first, then any later hours. */
  windows: readonly Window[];
  disabled: boolean;
  onChange: (windows: Window[]) => void;
}) {
  const id = useId();
  const name = overlayWeekdayLabels[day];
  const open = windows.length > 0;
  const problems = windows.map((window) => {
    const checked = windowSchema.safeParse(window);
    return checked.success ? null : (checked.error.issues[0]?.message ?? null);
  });
  const problem = problems.find(Boolean) ?? null;
  const set = (index: number, change: Partial<Window>) =>
    onChange(
      windows.map((window, at) =>
        at === index ? { ...window, ...change } : window,
      ),
    );
  const later = windows[0] ? laterHours(windows[0]) : null;
  return (
    <li className="grid grid-cols-[7.5rem_minmax(0,1fr)] items-start gap-x-3 gap-y-1 py-1.5 max-sm:grid-cols-1">
      <span className="flex h-7.5 items-center gap-2">
        <Checkbox
          id={id}
          checked={open}
          disabled={disabled}
          onCheckedChange={(on) =>
            onChange(on ? [{ day, open: "09:00", close: "17:00" }] : [])
          }
        />
        <label htmlFor={id} className="cursor-pointer text-foreground">
          {name}
        </label>
      </span>
      {open ? (
        <span className="grid gap-1.5">
          {windows.map((window, index) => (
            <span
              // A day's windows only grow or shrink at the end.
              // biome-ignore lint/suspicious/noArrayIndexKey: see above
              key={index}
              className="flex flex-wrap items-center gap-1.5"
            >
              <Input
                type="time"
                step={60}
                required
                aria-label={`${name}${index ? ", later hours," : ""} opens`}
                aria-invalid={!!problems[index] || undefined}
                value={window.open}
                disabled={disabled}
                className="w-[6.5rem] tabular-nums"
                onChange={(event) => set(index, { open: event.target.value })}
              />
              <span className="text-muted-foreground">to</span>
              <Input
                type="time"
                step={60}
                required
                aria-label={`${name}${index ? ", later hours," : ""} closes`}
                aria-invalid={!!problems[index] || undefined}
                value={window.close}
                disabled={disabled}
                className="w-[6.5rem] tabular-nums"
                onChange={(event) => set(index, { close: event.target.value })}
              />
              {index === 0 && windows.length === 1 ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  disabled={disabled || !later}
                  aria-label={`Add later hours on ${name}`}
                  title={
                    later
                      ? "Add later hours, after a break"
                      : "No time left in the day for later hours"
                  }
                  onClick={() => later && onChange([...windows, later])}
                >
                  <Plus />
                </Button>
              ) : index > 0 ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  disabled={disabled}
                  aria-label={`Remove the later hours on ${name}`}
                  onClick={() =>
                    onChange(windows.filter((_, at) => at !== index))
                  }
                >
                  <X />
                </Button>
              ) : null}
            </span>
          ))}
          {problem && (
            <span role="alert" className="text-[11px] text-destructive">
              {problem}
            </span>
          )}
        </span>
      ) : (
        <span className="flex h-7.5 items-center text-muted-foreground max-sm:hidden">
          Away
        </span>
      )}
    </li>
  );
}

function SettingsForm({
  saved,
  readOnly,
}: {
  saved: SupportSettings;
  readOnly: boolean;
}) {
  const client = useQueryClient();
  const [draft, setDraft] = useState(() => draftOf(saved));
  const ids = {
    greeting: useId(),
    replyTime: useId(),
    hours: useId(),
    zone: useId(),
    paths: useId(),
  };
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) =>
    setDraft((current) => ({ ...current, [key]: value }));
  const values = valuesOf(draft);
  const parsed = supportSettingsInputSchema.safeParse(values);
  const issue = (...path: (string | number)[]) =>
    parsed.success
      ? null
      : (parsed.error.issues.find((each) =>
          path.every((part, at) => each.path[at] === part),
        ) ?? null);
  const pathIssue = issue("pages", "paths");
  const pathProblem = pathIssue
    ? typeof pathIssue.path[2] === "number"
      ? `Line ${pathIssue.path[2] + 1}: ${pathIssue.message}`
      : `List up to ${supportLimits.pagePaths} pages.`
    : null;
  const changes = changesOf(values, saved);
  const changed = Object.keys(changes).length > 0;
  const save = useMutation({
    mutationFn: (input: SupportSettingsInput) => saveSupportSettings(input),
    onSuccess: (next) => {
      client.setQueryData(settingsKey, next);
      setDraft(draftOf(next));
      toast.success("Support settings saved. The chat shows them now.");
    },
    onError: (failure) => toast.error(`Not saved: ${failure.message}`),
  });
  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!changed || !parsed.success || readOnly) return;
    save.mutate(changes);
  };
  const off = readOnly || save.isPending;
  const windowsOf = (day: SupportWeekday) =>
    draft.hours.days.filter((window) => window.day === day);
  // Not put in order while it's edited: a row would swap under the time
  // being typed. Saving, and comparing with what's saved, order it.
  const setDay = (day: SupportWeekday, windows: Window[]) =>
    set("hours", {
      ...draft.hours,
      days: [
        ...draft.hours.days.filter((window) => window.day !== day),
        ...windows,
      ],
    });
  const listed = linesOf(draft.paths).length;

  return (
    <form onSubmit={onSubmit} className="grid gap-5" noValidate>
      <SettingsCard
        title="What it says"
        description="The first thing the panel says, and how soon it tells people to expect a reply while you're in."
      >
        <Field
          find="support.greeting"
          label="Greeting"
          htmlFor={ids.greeting}
          optional
          hint={`Empty for the default. ${supportLimits.greeting - draft.greeting.length} characters left.`}
          error={issue("greeting")?.message}
        >
          <Textarea
            id={ids.greeting}
            rows={2}
            value={draft.greeting}
            maxLength={supportLimits.greeting}
            placeholder={supportDefaultGreeting}
            disabled={off}
            onChange={(event) => set("greeting", event.target.value)}
          />
        </Field>
        <Field
          find="support.replyTime"
          label="Reply time"
          htmlFor={ids.replyTime}
          hint="Under the panel's title while you're in."
        >
          <Select
            value={draft.replyTime}
            disabled={off}
            onValueChange={(next) => set("replyTime", next as SupportReplyTime)}
          >
            <SelectTrigger id={ids.replyTime} className="w-full max-w-80">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {supportReplyTimes.map((each) => (
                <SelectItem key={each} value={each}>
                  {supportReplyTimeLabels[each]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </SettingsCard>

      <SettingsCard
        find="support.hours"
        title="Office hours"
        description="Outside them the panel says you're away and when you're back, and asks visitors for an email to answer them at. Messages still come in."
      >
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-0.5">
          <label htmlFor={ids.hours} className="text-foreground">
            Set office hours
          </label>
          <Switch
            id={ids.hours}
            checked={draft.hoursOn}
            disabled={off}
            aria-describedby={`${ids.hours}-help`}
            onCheckedChange={(on) => set("hoursOn", on)}
            className="row-span-2"
          />
          <p
            id={`${ids.hours}-help`}
            className="text-[12px] text-muted-foreground"
          >
            {draft.hoursOn
              ? "The panel says you're in during these hours."
              : "Off: the panel always says you're in."}
          </p>
        </div>
        {draft.hoursOn && (
          <>
            <Field
              label="Time zone"
              htmlFor={ids.zone}
              hint="The hours below are on this zone's clocks; visitors see them in their own."
              error={issue("hours", "timezone")?.message}
            >
              <TimeZonePicker
                id={ids.zone}
                value={draft.hours.timezone}
                disabled={off}
                invalid={!!issue("hours", "timezone")}
                onChange={(timezone) =>
                  set("hours", { ...draft.hours, timezone })
                }
              />
            </Field>
            <fieldset className="grid gap-1">
              <legend className="mb-1 text-foreground">Days</legend>
              <ul className="grid divide-y divide-border">
                {supportWeekdays.map((day) => (
                  <DayHours
                    key={day}
                    day={day}
                    windows={windowsOf(day)}
                    disabled={off}
                    onChange={(windows) => setDay(day, windows)}
                  />
                ))}
              </ul>
              {draft.hours.days.length === 0 && (
                <p className="text-[11px] text-muted-foreground">
                  With no days ticked, the panel always says you're away.
                </p>
              )}
            </fieldset>
          </>
        )}
      </SettingsCard>

      <SettingsCard
        find="support.pages"
        title="Which pages"
        description="Which of the site's pages show the bubble. The app shows it on every page."
      >
        <RadioCards
          aria-label="Which pages"
          columns={3}
          options={pageModes.map((mode) => ({ ...mode }))}
          value={draft.mode}
          disabled={off}
          onValueChange={(next) => set("mode", next as SupportPages["mode"])}
        />
        {draft.mode !== "all" && (
          <Field
            label={draft.mode === "only" ? "Pages with it" : "Pages without it"}
            htmlFor={ids.paths}
            hint={
              draft.mode === "only" && listed === 0
                ? "With none listed, no page of the site shows it."
                : "One path a line, like /pricing. End one with * for every page under it, like /docs/*."
            }
            error={pathProblem}
          >
            <Textarea
              id={ids.paths}
              rows={4}
              value={draft.paths}
              placeholder={"/pricing\n/docs/*"}
              spellCheck={false}
              autoCapitalize="off"
              disabled={off}
              className="font-mono"
              onChange={(event) => set("paths", event.target.value)}
            />
          </Field>
        )}
      </SettingsCard>

      <div className="sticky bottom-4 z-10 flex items-center justify-between gap-3 rounded-xl border border-(--fr-card-border) bg-card px-3.25 py-2.5 shadow-card">
        <span className="min-w-0 text-muted-foreground">
          {changed ? "You have unsaved changes." : "All saved."}
        </span>
        <span className="flex shrink-0 gap-2">
          {changed && !readOnly && (
            <Button
              type="button"
              variant="ghost"
              disabled={save.isPending}
              onClick={() => setDraft(draftOf(saved))}
            >
              Discard
            </Button>
          )}
          <Button
            type="submit"
            loading={save.isPending}
            disabled={readOnly || !changed || !parsed.success}
          >
            Save
          </Button>
        </span>
      </div>
    </form>
  );
}

export default function AdminSupportSettingsPage() {
  const settings = useQuery(supportSettingsOptions);
  const session = useQuery(sessionOptions);
  const readOnly = isReadOnly(session.data?.user.role);
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex h-12.75 shrink-0 items-center gap-1 border-border border-b px-2.5">
        <Button variant="ghost" size="icon" asChild>
          <Link to="/admin/support" aria-label="Back to Support">
            <ChevronLeft />
          </Link>
        </Button>
        <h1 className="font-[550] text-[12px] text-foreground">
          Support settings
        </h1>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto grid w-full max-w-180 gap-5 px-5 pt-8 pb-20 max-sm:px-3">
          {readOnly && (
            <p role="status" className="text-muted-foreground">
              The read-only demo can't change these.
            </p>
          )}
          {/* A failed refetch in the background keeps the form, and what's
              been typed in it. */}
          {settings.data ? (
            <>
              <Switches saved={settings.data} readOnly={readOnly} />
              <SettingsForm saved={settings.data} readOnly={readOnly} />
            </>
          ) : settings.isError ? (
            <QueryError
              error={settings.error}
              retry={() => settings.refetch()}
            />
          ) : (
            <Loading />
          )}
          <AgentSettings readOnly={readOnly} />
          <TeamSettings readOnly={readOnly} />
          <SavedReplies readOnly={readOnly} />
          <SupportImport readOnly={readOnly} />
        </div>
      </div>
    </div>
  );
}
