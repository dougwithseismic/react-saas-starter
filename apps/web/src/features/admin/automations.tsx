/*
 * Admin → Automations (PRD 82): ready-made recipes (the weekly report and
 * the publish notification from part A, the site audit from part B), each
 * sent to the channels an admin picks: email to chosen admins, the Slack
 * channel from Admin → Alerts, and one endpoint from Admin → Integrations.
 * Every run is logged with what each channel did. The open recipe is in the
 * URL, and so is the audit's filter.
 */
import {
  type Automation,
  type AutomationChannelResult,
  type AutomationList,
  type AutomationOptions,
  type AutomationRecipe,
  type AutomationRun,
  type AutomationSchedule,
  type AutomationUpdate,
  automationChannelLabels,
  automationLimits,
  automationRunSchema,
  automationSchema,
  formatAmount,
  formatChange,
  isReadOnly,
  publishedName,
  siteAuditSummaryText,
  staleDayChoices,
  staleDaysText,
  type WeeklyReport,
  weekdayNames,
} from "@repo/contracts";
import {
  Alert,
  Badge,
  Button,
  CheckboxField,
  createDataTableColumnHelper,
  DataTable,
  ListRow,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SettingsCard,
  SettingsPage,
  Switch,
  toast,
} from "@repo/ui";
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Link, useSearch } from "@tanstack/react-router";
import {
  CalendarClock,
  ChevronDown,
  Hash,
  History,
  Mail,
  Megaphone,
  ScanSearch,
  Send,
  Webhook,
} from "lucide-react";
import { type ReactNode, useCallback, useId, useMemo, useState } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { post } from "../../lib/api";
import { relativeTime } from "../account/shared";
import { sessionOptions } from "../auth/queries";
import { AutomationsTabs } from "./automations-tabs";
import {
  adminKey,
  automationRunsOptions,
  automationsOptions,
  weeklyPreviewOptions,
} from "./queries";
import { SiteAuditCard } from "./site-audit";

const recipeIcons: Record<AutomationRecipe, typeof CalendarClock> = {
  "weekly-report": CalendarClock,
  "publish-notification": Megaphone,
  "site-audit": ScanSearch,
};
const channelIcons = { email: Mail, slack: Hash, webhook: Webhook } as const;

const runBadges: Record<
  AutomationRun["status"],
  {
    label: string;
    variant: "success" | "warning" | "destructive" | "neutral";
  }
> = {
  sent: { label: "Sent", variant: "success" },
  partial: { label: "Partly sent", variant: "warning" },
  failed: { label: "Failed", variant: "destructive" },
  skipped: { label: "Skipped", variant: "neutral" },
};
const channelBadges: Record<
  AutomationChannelResult["status"],
  { label: string; variant: "success" | "destructive" | "neutral" }
> = {
  sent: { label: "Sent", variant: "success" },
  failed: { label: "Failed", variant: "destructive" },
  skipped: { label: "Skipped", variant: "neutral" },
};

const pad = (value: number) => String(value).padStart(2, "0");
const hours = Array.from({ length: 24 }, (_, hour) => hour);
const plural = (count: number, one: string, many = `${one}s`) =>
  `${count.toLocaleString()} ${count === 1 ? one : many}`;

/** "Mondays at 08:00 UTC". */
function scheduleText(schedule: AutomationSchedule) {
  return `${weekdayNames[schedule.weekday]}s at ${pad(schedule.hour)}:00 UTC`;
}

/** The next time the schedule falls, as a date. */
function nextOccurrence(schedule: AutomationSchedule, from = new Date()) {
  const next = new Date(
    Date.UTC(
      from.getUTCFullYear(),
      from.getUTCMonth(),
      from.getUTCDate(),
      schedule.hour,
    ),
  );
  next.setUTCDate(
    next.getUTCDate() + ((schedule.weekday - next.getUTCDay() + 7) % 7),
  );
  if (next <= from) next.setUTCDate(next.getUTCDate() + 7);
  return next;
}

/** "That's Monday 09:00 your time (Europe/London)", or null in UTC. */
function localTimeText(schedule: AutomationSchedule) {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (!zone || zone === "UTC" || zone === "Etc/UTC") return null;
  const local = nextOccurrence(schedule).toLocaleString(undefined, {
    weekday: "long",
    hour: "2-digit",
    minute: "2-digit",
  });
  return `That's ${local} your time (${zone.replaceAll("_", " ")}).`;
}

function utcDateText(iso: string) {
  return `${new Date(iso).toLocaleString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
  })} UTC`;
}

/** "Email to 2 admins · Slack", or what's missing. */
function channelsText(automation: Automation) {
  const { email, slack, webhook } = automation.channels;
  const on = [
    email.on && `Email to ${plural(email.adminIds.length, "admin")}`,
    slack.on && "Slack",
    webhook.on && "Webhook",
  ].filter(Boolean);
  return on.length ? on.join(" · ") : "No channels yet";
}

function summaryText(automation: Automation) {
  if (!automation.enabled) return "Off";
  const when = automation.schedule
    ? scheduleText(automation.schedule)
    : "On every publish";
  return `${when} · ${channelsText(automation)}`;
}

/** Saves a change at once, showing it before the server answers. */
function useUpdate(recipe: AutomationRecipe) {
  const queryClient = useQueryClient();
  const key = automationsOptions.queryKey;
  const mutationKey = ["automation", recipe];
  return useMutation({
    mutationKey,
    // One change at a time, in order: a switch and a tick straight after it
    // each save on top of the other.
    scope: { id: `automation-${recipe}` },
    mutationFn: (change: AutomationUpdate) =>
      post(
        `/api/admin/automations/${recipe}`,
        automationSchema,
        change,
        "PATCH",
      ),
    onMutate: async (change) => {
      await queryClient.cancelQueries({ queryKey: key });
      const before = queryClient.getQueryData<AutomationList>(key);
      if (before)
        queryClient.setQueryData<AutomationList>(key, {
          ...before,
          automations: before.automations.map((entry) =>
            entry.id === recipe
              ? {
                  ...entry,
                  enabled: change.enabled ?? entry.enabled,
                  schedule:
                    entry.schedule && change.schedule
                      ? change.schedule
                      : entry.schedule,
                  staleDays:
                    entry.staleDays !== null && change.staleDays !== undefined
                      ? change.staleDays
                      : entry.staleDays,
                  channels: {
                    email: {
                      ...entry.channels.email,
                      ...change.channels?.email,
                    },
                    slack: {
                      ...entry.channels.slack,
                      ...change.channels?.slack,
                    },
                    webhook: {
                      ...entry.channels.webhook,
                      ...change.channels?.webhook,
                    },
                  },
                }
              : entry,
          ),
        });
      return { before };
    },
    onError: (error, _change, context) => {
      if (context?.before) queryClient.setQueryData(key, context.before);
      toast.error(error.message);
    },
    onSuccess: (saved, change) => {
      // A change still waiting keeps showing; the last answer is the truth.
      if (queryClient.isMutating({ mutationKey }) <= 1)
        queryClient.setQueryData<AutomationList>(key, (current) =>
          current
            ? {
                ...current,
                automations: current.automations.map((entry) =>
                  entry.id === saved.id ? saved : entry,
                ),
              }
            : current,
        );
      if (change.enabled !== undefined)
        toast.success(
          change.enabled ? `${saved.label} is on` : `${saved.label} is off`,
        );
    },
  });
}

function IconTile({ children }: { children: ReactNode }) {
  return (
    <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-(--fr-input) text-muted-foreground [&_svg]:size-4">
      {children}
    </span>
  );
}

function RecipeRow({
  automation,
  open,
  readOnly,
}: {
  automation: Automation;
  open: boolean;
  readOnly: boolean;
}) {
  const update = useUpdate(automation.id);
  const Icon = recipeIcons[automation.id];
  const last = automation.lastRun;
  return (
    <li aria-label={automation.label}>
      <ListRow
        className={open ? "bg-(--fr-input)/60" : undefined}
        leading={
          <IconTile>
            <Icon aria-hidden />
          </IconTile>
        }
        title={
          <Link
            to="/admin/automations"
            search={{ recipe: automation.id }}
            aria-current={open ? "true" : undefined}
            className="text-foreground hover:underline focus-visible:underline"
          >
            {automation.label}
          </Link>
        }
        description={
          // Wraps, so the schedule and channels show on a phone too.
          <span className="whitespace-normal">
            {summaryText(automation)}
            {last && (
              <>
                {" · "}
                Last run {relativeTime(last.createdAt)}
              </>
            )}
          </span>
        }
        trailing={
          <>
            {last && (
              <Badge variant={runBadge(last).variant}>
                {runBadge(last).label}
              </Badge>
            )}
            <Switch
              aria-label={`Turn on ${automation.label}`}
              checked={automation.enabled}
              disabled={readOnly}
              onCheckedChange={(enabled) => update.mutate({ enabled })}
            />
          </>
        }
      />
    </li>
  );
}

function Schedule({
  automation,
  readOnly,
}: {
  automation: Automation;
  readOnly: boolean;
}) {
  const update = useUpdate(automation.id);
  const schedule = automation.schedule;
  if (!schedule) return null;
  const local = localTimeText(schedule);
  return (
    <fieldset className="m-0 grid min-w-0 gap-2 border-0 p-0">
      <legend className="mb-2 p-0 font-[550] text-foreground">When</legend>
      <div className="flex flex-wrap items-center gap-2">
        <Select
          value={String(schedule.weekday)}
          disabled={readOnly}
          onValueChange={(value) =>
            update.mutate({
              schedule: { ...schedule, weekday: Number(value) },
            })
          }
        >
          <SelectTrigger aria-label="Day" className="w-auto min-w-32">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {weekdayNames.map((name, index) => (
              <SelectItem key={name} value={String(index)}>
                {name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <span className="text-(--fr-text-muted)">at</span>
        <Select
          value={String(schedule.hour)}
          disabled={readOnly}
          onValueChange={(value) =>
            update.mutate({
              schedule: { ...schedule, hour: Number(value) },
            })
          }
        >
          <SelectTrigger aria-label="Hour (UTC)" className="w-auto min-w-20">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {hours.map((hour) => (
              <SelectItem key={hour} value={String(hour)}>
                {pad(hour)}:00
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <span className="text-(--fr-text-muted)">UTC</span>
      </div>
      <p className="text-(--fr-text-muted) leading-[1.6]">
        {[
          local,
          automation.enabled && automation.nextRunAt
            ? `Next: ${utcDateText(automation.nextRunAt)}.`
            : automation.id === "site-audit"
              ? "Once it's on, the first audit runs at the next time you pick."
              : "Once it's on, the first report goes at the next time you pick.",
        ]
          .filter(Boolean)
          .join(" ")}{" "}
        {automation.id === "site-audit"
          ? "Each audit checks the live site as it is then."
          : "It covers the last 7 whole days (UTC) against the 7 before."}
      </p>
    </fieldset>
  );
}

/** The stale-content nudge: how long unchanged before a page is listed. */
function StaleDays({
  automation,
  readOnly,
}: {
  automation: Automation;
  readOnly: boolean;
}) {
  const update = useUpdate(automation.id);
  const id = useId();
  const days = automation.staleDays;
  if (days === null) return null;
  // A value saved through the API that isn't one of the choices still shows.
  const choices = [...new Set([...staleDayChoices, days])].sort(
    (a, b) => a - b,
  );
  return (
    <div className="grid gap-2">
      <label htmlFor={id} className="font-[550] text-foreground">
        Pages to refresh
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-(--fr-text-muted)">Unchanged for</span>
        <Select
          value={String(days)}
          disabled={readOnly}
          onValueChange={(value) => update.mutate({ staleDays: Number(value) })}
        >
          <SelectTrigger id={id} className="w-auto min-w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {choices.map((choice) => (
              <SelectItem key={choice} value={String(choice)}>
                {staleDaysText(choice)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <p className="text-(--fr-text-muted) leading-[1.6]">
        Each audit lists the published pages nobody has changed in that long, so
        prices, dates and screenshots get a second look.
      </p>
    </div>
  );
}

function ChannelRow({
  channel,
  on,
  readOnly,
  onChange,
  description,
  children,
}: {
  channel: keyof typeof channelIcons;
  on: boolean;
  readOnly: boolean;
  onChange: (on: boolean) => void;
  description: ReactNode;
  children?: ReactNode;
}) {
  const id = useId();
  const Icon = channelIcons[channel];
  return (
    <li className="grid gap-2.5 border-(--fr-card-border) border-b py-3 first:pt-0.5 last:border-b-0 last:pb-0.5">
      <div className="flex items-start gap-3">
        <IconTile>
          <Icon aria-hidden />
        </IconTile>
        <div className="grid min-w-0 flex-1 gap-0.5">
          <label htmlFor={id} className="font-[550] text-foreground">
            {automationChannelLabels[channel]}
          </label>
          <span className="text-(--fr-text-muted) leading-[1.5]">
            {description}
          </span>
        </div>
        <Switch
          id={id}
          checked={on}
          disabled={readOnly}
          onCheckedChange={onChange}
        />
      </div>
      {on && children && <div className="grid gap-2 sm:pl-11">{children}</div>}
    </li>
  );
}

function Channels({
  automation,
  options,
  readOnly,
}: {
  automation: Automation;
  options: AutomationOptions;
  readOnly: boolean;
}) {
  const update = useUpdate(automation.id);
  const { email, slack, webhook } = automation.channels;
  const endpoint = options.webhooks.find(
    (entry) => entry.id === webhook.endpointId,
  );
  const picked = new Set(email.adminIds);
  const noChannel = automation.enabled && !email.on && !slack.on && !webhook.on;
  return (
    <div className="grid gap-2">
      <span className="font-[550] text-foreground">Where it goes</span>
      {noChannel && (
        <Alert tone="warning" title="Nothing will be sent">
          Turn on at least one channel below; until then each run is logged as
          skipped.
        </Alert>
      )}
      <ul aria-label="Channels" className="grid">
        <ChannelRow
          channel="email"
          on={email.on}
          readOnly={readOnly}
          onChange={(on) => update.mutate({ channels: { email: { on } } })}
          description={
            options.email.ready
              ? email.adminIds.length
                ? `To ${plural(email.adminIds.length, "admin")}, by email`
                : "To the admins you pick, by email"
              : "Email isn't set up on this server"
          }
        >
          {!options.email.ready && (
            <Alert tone="warning" title="Email will be skipped">
              {options.email.missing}
            </Alert>
          )}
          {options.admins.length === 0 ? (
            <p className="text-(--fr-text-muted)">No admins yet.</p>
          ) : (
            <fieldset className="grid gap-2">
              <legend className="sr-only">Admins to email</legend>
              {options.admins.map((admin) => (
                <CheckboxField
                  key={admin.id}
                  label={admin.name || admin.email}
                  description={admin.name ? admin.email : undefined}
                  checked={picked.has(admin.id)}
                  disabled={readOnly}
                  onCheckedChange={(checked) =>
                    update.mutate({
                      channels: {
                        email: {
                          adminIds: checked
                            ? [...email.adminIds, admin.id]
                            : email.adminIds.filter((id) => id !== admin.id),
                        },
                      },
                    })
                  }
                />
              ))}
            </fieldset>
          )}
          {email.adminIds.length === 0 && options.admins.length > 0 && (
            <p className="text-warning">Pick at least one admin to email.</p>
          )}
        </ChannelRow>
        <ChannelRow
          channel="slack"
          on={slack.on}
          readOnly={readOnly}
          onChange={(on) => update.mutate({ channels: { slack: { on } } })}
          description={
            options.slack.masked ? (
              <>
                The Alerts channel,{" "}
                <span className="font-mono text-[12px]">
                  {options.slack.masked}
                </span>
                {options.slack.kind === "webhook" && " (gets JSON)"}
              </>
            ) : (
              <>
                No Slack channel yet:{" "}
                <Link to="/admin/alerts" className="underline">
                  set one in Alerts
                </Link>
              </>
            )
          }
        />
        <ChannelRow
          channel="webhook"
          on={webhook.on}
          readOnly={readOnly}
          onChange={(on) => update.mutate({ channels: { webhook: { on } } })}
          description={
            endpoint ? (
              <>
                {endpoint.name}
                {!endpoint.enabled && " (turned off in Integrations)"}, signed
                like every Integrations webhook
              </>
            ) : options.webhooks.length ? (
              "Pick an endpoint from Integrations"
            ) : (
              <>
                No webhooks yet:{" "}
                <Link to="/admin/integrations" className="underline">
                  add one in Integrations
                </Link>
              </>
            )
          }
        >
          {options.webhooks.length > 0 && (
            <Select
              value={webhook.endpointId ?? "__none__"}
              disabled={readOnly}
              onValueChange={(value) =>
                update.mutate({
                  channels: {
                    webhook: {
                      endpointId: value === "__none__" ? null : value,
                    },
                  },
                })
              }
            >
              <SelectTrigger
                aria-label="Webhook endpoint"
                className="w-full max-w-full"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">Pick an endpoint…</SelectItem>
                {options.webhooks.map((entry) => (
                  <SelectItem key={entry.id} value={entry.id}>
                    {entry.name} ({entry.url}){entry.enabled ? "" : ", off"}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </ChannelRow>
      </ul>
    </div>
  );
}

function ChannelResults({ results }: { results: AutomationChannelResult[] }) {
  if (!results.length)
    return (
      <p className="text-(--fr-text-muted)">
        No channel was on, so nothing was sent.
      </p>
    );
  return (
    <ul aria-label="Channel results" className="grid gap-1.5">
      {results.map((result) => {
        const badge = channelBadges[result.status];
        return (
          <li
            key={result.channel}
            className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5"
          >
            <span className="font-[550] text-foreground">
              {automationChannelLabels[result.channel]}
            </span>
            <Badge variant={badge.variant}>{badge.label}</Badge>
            {result.target && (
              <span className="min-w-0 break-all text-(--fr-text-muted)">
                {result.target}
              </span>
            )}
            {result.detail && (
              <span
                className={`basis-full ${result.status === "failed" ? "text-destructive" : "text-(--fr-text-muted)"}`}
              >
                {result.detail}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

const testTitles: Record<
  AutomationRun["status"],
  { tone: "success" | "warning" | "danger" | "neutral"; title: string }
> = {
  sent: { tone: "success", title: "Test sent" },
  partial: { tone: "warning", title: "Sent to some channels, not all" },
  failed: { tone: "danger", title: "The test didn't send" },
  skipped: { tone: "neutral", title: "Nothing was sent" },
};

function TestSend({ automation }: { automation: Automation }) {
  const queryClient = useQueryClient();
  const [result, setResult] = useState<AutomationRun | null>(null);
  const test = useMutation({
    mutationFn: () =>
      post(
        `/api/admin/automations/${automation.id}/test`,
        automationRunSchema,
        undefined,
      ),
    onSuccess: (run) => {
      setResult(run);
      void queryClient.invalidateQueries({
        queryKey: [...adminKey, "automations"],
      });
    },
    onError: (error) => toast.error(error.message),
  });
  const title = result ? testTitles[result.status] : null;
  return (
    <div className="grid gap-2.5 border-(--fr-card-border) border-t pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 flex-1 text-(--fr-text-muted) leading-[1.5]">
          {automation.id === "weekly-report"
            ? "Sends this week's report now to the channels that are on, marked as a test."
            : "Sends the latest publish (or a sample) now to the channels that are on, marked as a test."}
        </p>
        <Button
          size="sm"
          variant="secondary"
          loading={test.isPending}
          onClick={() => test.mutate()}
        >
          <Send /> Send a test now
        </Button>
      </div>
      {result && title && (
        <Alert tone={title.tone} title={title.title}>
          <ChannelResults results={result.channels} />
        </Alert>
      )}
    </div>
  );
}

function RecipeSettings({
  automation,
  options,
  readOnly,
}: {
  automation: Automation;
  options: AutomationOptions;
  readOnly: boolean;
}) {
  return (
    <SettingsCard title={automation.label} description={automation.description}>
      <div className="grid gap-5">
        <Schedule automation={automation} readOnly={readOnly} />
        <StaleDays automation={automation} readOnly={readOnly} />
        <Channels
          automation={automation}
          options={options}
          readOnly={readOnly}
        />
        {/* The audit's Run now, with its findings, stands in for a test. */}
        {!readOnly && automation.id !== "site-audit" && (
          <TestSend automation={automation} />
        )}
      </div>
    </SettingsCard>
  );
}

function changeTone(current: number, change: number | null) {
  if (change === null) return current > 0 ? "text-success" : "";
  if (Math.round(change * 100) === 0) return "";
  return change > 0 ? "text-success" : "text-destructive";
}

/** Each figure: the three counts, then revenue per currency. */
function figures(report: WeeklyReport) {
  return [
    ...report.metrics.map((metric) => ({
      key: metric.key,
      label: metric.label,
      value: metric.current.toLocaleString(),
      current: metric.current,
      change: metric.change,
    })),
    ...(report.revenue.length
      ? report.revenue.map((row) => ({
          key: `revenue-${row.currency}`,
          label:
            report.revenue.length > 1
              ? `Revenue (${row.currency.toUpperCase()})`
              : "Revenue",
          value: formatAmount(row.current, row.currency),
          current: row.current,
          change: row.change,
        }))
      : [
          {
            key: "revenue",
            label: "Revenue",
            value: "None",
            current: 0,
            change: null,
          },
        ]),
  ];
}

function ReportFigures({ report }: { report: WeeklyReport }) {
  return (
    <div className="grid gap-3">
      <dl className="grid grid-cols-4 gap-2 max-sm:grid-cols-2">
        {figures(report).map((figure) => (
          <div
            key={figure.key}
            className="grid gap-0.5 rounded-lg border border-(--fr-card-border) px-3 py-2.5"
          >
            <dt className="text-(--fr-text-muted)">{figure.label}</dt>
            <dd className="font-[550] text-[15px] text-foreground tabular-nums">
              {figure.value}
            </dd>
            <dd
              className={`text-[11px] ${changeTone(figure.current, figure.change) || "text-(--fr-text-muted)"}`}
            >
              {formatChange(figure.current, figure.change)}
            </dd>
          </div>
        ))}
      </dl>
      <div className="grid gap-1">
        <span className="font-[550] text-foreground">Top pages</span>
        {report.topPages.length ? (
          <ol className="grid">
            {report.topPages.map((page) => (
              <li
                key={page.path}
                className="flex items-baseline gap-3 border-(--fr-card-border) border-b py-1.5 last:border-b-0"
              >
                <span className="min-w-0 flex-1 truncate font-mono text-[12px] text-foreground">
                  {page.path}
                </span>
                <span className="text-foreground tabular-nums">
                  {plural(page.views, "view")}
                </span>
                <span
                  className={`w-16 text-right text-[11px] ${changeTone(page.views, page.change) || "text-(--fr-text-muted)"}`}
                >
                  {formatChange(page.views, page.change)}
                </span>
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-(--fr-text-muted)">No page views this week.</p>
        )}
      </div>
    </div>
  );
}

function dayText(day: string, withYear = false) {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    ...(withYear ? { year: "numeric" } : {}),
    timeZone: "UTC",
  });
}

function Preview() {
  const preview = useQuery(weeklyPreviewOptions);
  return (
    <SettingsCard
      title="This week's numbers"
      description={
        preview.data
          ? `What the report would send now: ${dayText(preview.data.period.from)} – ${dayText(preview.data.period.to, true)}, against the 7 days before.`
          : "What the report would send now."
      }
    >
      {preview.isPending ? (
        <Loading />
      ) : preview.isError ? (
        <QueryError error={preview.error} retry={() => preview.refetch()} />
      ) : (
        <ReportFigures report={preview.data} />
      )}
    </SettingsCard>
  );
}

const triggerText = (run: AutomationRun) =>
  run.trigger === "test"
    ? `Test${run.actorEmail ? ` by ${run.actorEmail}` : ""}`
    : run.trigger === "manual"
      ? `Run now${run.actorEmail ? ` by ${run.actorEmail}` : ""}`
      : run.trigger === "schedule"
        ? "Scheduled"
        : "On publish";

/** An audit that ran with no channel on was still a run: it says so plainly. */
function runBadge(run: AutomationRun) {
  if (run.output.error)
    return { label: "Stopped", variant: "destructive" } as const;
  if (run.output.audit && run.status === "skipped")
    return { label: "Not sent", variant: "neutral" } as const;
  return runBadges[run.status];
}

const automationRunHelper = createDataTableColumnHelper<AutomationRun>();

function RunDetailPanel({ run }: { run: AutomationRun }) {
  return (
    <div className="grid gap-3 rounded-lg bg-(--fr-input)/60 p-3">
      {run.output.error ? (
        <p className="text-destructive">{run.output.error}</p>
      ) : (
        <ChannelResults results={run.channels} />
      )}
      {run.output.audit && (
        <p className="text-(--fr-text-muted) leading-[1.5]">
          {siteAuditSummaryText(run.output.audit)}.{" "}
          {staleDaysText(run.output.audit.staleDays)} for pages to refresh.
        </p>
      )}
      {run.output.report && <ReportFigures report={run.output.report} />}
      {run.output.published && (
        <ul aria-label="Published" className="grid gap-1">
          {run.output.published.map((item) => (
            <li key={item.pageId} className="min-w-0">
              <a
                href={item.url}
                target="_blank"
                rel="noreferrer"
                className="text-foreground underline"
              >
                {publishedName(item)}
              </a>
              <span className="text-(--fr-text-muted)">
                {item.times > 1 ? ` (${item.times} times)` : ""} by{" "}
                {item.by.name || item.by.email}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function RunLog({ recipe }: { recipe: AutomationRecipe }) {
  const [limit, setLimit] = useState<number>(automationLimits.runsListed);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const runs = useQuery({
    ...automationRunsOptions(recipe, limit),
    placeholderData: keepPreviousData,
  });

  const toggle = useCallback(
    (id: string) =>
      setExpanded((prev) => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      }),
    [],
  );

  const columns = useMemo(
    () => [
      automationRunHelper.accessor("status", {
        header: "Status",
        cell: (info) => {
          const badge = runBadge(info.row.original);
          return <Badge variant={badge.variant}>{badge.label}</Badge>;
        },
      }),
      automationRunHelper.accessor("trigger", {
        header: "Trigger",
        cell: (info) => (
          <span className="text-foreground">
            {triggerText(info.row.original)}
          </span>
        ),
      }),
      automationRunHelper.accessor("summary", {
        header: "Summary",
        cell: (info) => (
          <span className="block max-w-80 truncate text-(--fr-text-muted)">
            {info.getValue()}
          </span>
        ),
      }),
      automationRunHelper.accessor("createdAt", {
        header: "When",
        cell: (info) => {
          const at = info.getValue();
          return (
            <time
              dateTime={at}
              title={new Date(at).toLocaleString()}
              className="tabular-nums text-(--fr-text-muted)"
            >
              {relativeTime(at)}
            </time>
          );
        },
      }),
      automationRunHelper.display({
        id: "expand",
        header: "",
        enableSorting: false,
        cell: (info) => {
          const isOpen = expanded.has(info.row.original.id);
          return (
            <button
              type="button"
              aria-expanded={isOpen}
              aria-label={isOpen ? "Hide details" : "Show details"}
              onClick={(event) => {
                event.stopPropagation();
                toggle(info.row.original.id);
              }}
              className="flex size-6 items-center justify-center rounded-sm text-(--fr-text-muted) hover:bg-button hover:text-foreground"
            >
              <ChevronDown
                aria-hidden
                className={`size-4 transition-transform ${isOpen ? "rotate-180" : ""}`}
              />
            </button>
          );
        },
      }),
    ],
    [expanded, toggle],
  );

  return (
    <SettingsCard
      title="Run log"
      description={`Every run, newest first, showing 10 per page with what each channel did. The last ${automationLimits.runsKept} are kept.`}
    >
      {runs.isPending ? (
        <Loading />
      ) : runs.isError ? (
        <QueryError error={runs.error} retry={() => runs.refetch()} />
      ) : runs.data.runs.length === 0 ? (
        <div className="grid justify-items-center gap-1.5 px-4 py-6 text-center">
          <History aria-hidden className="size-5 text-(--fr-text-muted)" />
          <p className="text-foreground">No runs yet</p>
          <p className="max-w-[44ch] text-(--fr-text-muted) leading-[1.6]">
            {recipe === "weekly-report"
              ? "Each report shows here when it goes, and so does every test."
              : recipe === "site-audit"
                ? "Each audit shows here when it runs, on its schedule or from Run now."
                : "Each publish notice shows here when it goes, and so does every test."}
          </p>
        </div>
      ) : (
        <>
          <DataTable
            data={runs.data.runs}
            columns={columns}
            getRowId={(row) => row.id}
            pageSize={10}
            dense
            ariaLabel="Runs"
            searchPlaceholder="Search runs…"
            globalFilterFn={(run, query) =>
              run.summary.toLowerCase().includes(query) ||
              triggerText(run).toLowerCase().includes(query) ||
              runBadge(run).label.toLowerCase().includes(query)
            }
            onRowClick={(run) => toggle(run.id)}
            renderSubRow={(run) =>
              expanded.has(run.id) ? <RunDetailPanel run={run} /> : null
            }
          />
          {runs.data.total > runs.data.runs.length && (
            <div className="flex justify-center">
              <Button
                size="sm"
                variant="ghost"
                loading={runs.isFetching}
                onClick={() =>
                  setLimit((current) =>
                    Math.min(
                      current + automationLimits.runsListed,
                      automationLimits.runsKept,
                    ),
                  )
                }
              >
                Show more ({runs.data.total - runs.data.runs.length} older)
              </Button>
            </div>
          )}
        </>
      )}
    </SettingsCard>
  );
}

export default function AdminAutomationsPage() {
  const automations = useQuery(automationsOptions);
  const session = useQuery(sessionOptions);
  // Viewers see everything; the server refuses their changes.
  const readOnly = isReadOnly(session.data?.user.role);
  const search = useSearch({ from: "/admin/automations" });
  const list = automations.data?.automations ?? [];
  const open =
    list.find((entry) => entry.id === search.recipe) ?? list[0] ?? null;
  return (
    <div className="flex-1 overflow-y-auto">
      <AutomationsTabs current="recipes" />
      <SettingsPage
        className="pt-5"
        title="Automations"
        description="A weekly report of how the site did, a note when someone publishes, and a site audit that finds broken links and missing alt text, sent by email, to Slack or to a webhook. Each is off until you turn it on, and every run is logged."
      >
        {automations.isPending ? (
          <Loading />
        ) : automations.isError ? (
          <QueryError
            error={automations.error}
            retry={() => automations.refetch()}
          />
        ) : (
          <>
            <SettingsCard title="Recipes" className="gap-0 p-0">
              <ul aria-label="Recipes" className="grid">
                {list.map((automation) => (
                  <RecipeRow
                    key={automation.id}
                    automation={automation}
                    open={automation.id === open?.id}
                    readOnly={readOnly}
                  />
                ))}
              </ul>
            </SettingsCard>
            {open && (
              <>
                <RecipeSettings
                  key={open.id}
                  automation={open}
                  options={automations.data.options}
                  readOnly={readOnly}
                />
                {open.id === "weekly-report" && <Preview />}
                {open.id === "site-audit" && (
                  <SiteAuditCard
                    readOnly={readOnly}
                    channelsOn={
                      open.channels.email.on ||
                      open.channels.slack.on ||
                      open.channels.webhook.on
                    }
                  />
                )}
                <RunLog key={`${open.id}-runs`} recipe={open.id} />
              </>
            )}
          </>
        )}
      </SettingsPage>
    </div>
  );
}
