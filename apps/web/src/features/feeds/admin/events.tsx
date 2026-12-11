/*
 * Admin → Store → Feeds → Events (PRD 103, parts A and C2): whether Meta's
 * pixel, Conversions API and catalogue are connected, and Pinterest's
 * Conversions API and TikTok's Events API (and, by name, the server's
 * variables still to set), whether the cookie banner can give the yes they
 * need, a pause after a platform refused its token, each one's test mode,
 * Limited Data Use, and the last events sent with what happened to each.
 */
import {
  type AdPlatform,
  adPlatformLabels,
  adPlatforms,
  type EventPlatform,
  type EventPlatformStatus,
  eventPlatformSettingsInputSchema,
  eventPlatformStatusSchema,
  type MetaEventRow,
  type MetaEventStatus,
  type MetaStatus,
  metaSettingsInputSchema,
  metaStatusSchema,
  type TrackingProxyStatus,
} from "@repo/contracts";
import {
  Alert,
  Badge,
  Button,
  createDataTableColumnHelper,
  DataTable,
  Field,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SettingsCard,
  Switch,
  toast,
} from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowLeft, Check, Minus } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { z } from "zod";
import { Loading, QueryError } from "../../../components/query-state";
import { post } from "../../../lib/api";
import { queryClient } from "../../../lib/query-client";
import { Tile } from "../../admin/list";
import { useReadOnly } from "../../store/admin/shared";
import { metaEventsOptions, refreshFeeds } from "../queries";

const when = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString(undefined, {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })
    : "";

const pieces = [
  {
    key: "pixel",
    title: "Pixel",
    needs: ["META_DATASET_ID"],
    what: "Loads in visitors' browsers, only once they've said yes to the cookie banner, on the site, cart and checkout.",
  },
  {
    key: "events",
    title: "Conversions API",
    needs: ["META_DATASET_ID", "META_CAPI_ACCESS_TOKEN"],
    what: "Sends the same events from the server, with the same ids, so Meta counts each once even when an ad blocker stops the pixel. Purchase comes only from Stripe's payment.",
  },
  {
    key: "catalog",
    title: "Catalogue updates",
    needs: ["META_CATALOG_ID", "META_CAPI_ACCESS_TOKEN"],
    what: "Sends a price or stock change to the catalogue within minutes, from the feed set to send changes.",
  },
] as const;

const statusBadge: Record<
  MetaEventStatus,
  "success" | "warning" | "destructive"
> = {
  sent: "success",
  queued: "warning",
  failed: "destructive",
};
const statusLabel: Record<MetaEventStatus, string> = {
  sent: "Sent",
  queued: "Waiting",
  failed: "Failed",
};

/**
 * The ad platforms need a visitor's yes, and only the banner on opt-in
 * asks for one: off, or a notice, leaves them off for everyone.
 */
export function MetaConsentNotice({ status }: { status: MetaStatus }) {
  if (status.consentMode === "opt-in") return null;
  return (
    <Alert
      tone="warning"
      title="The ad platforms stay off until the cookie banner asks for consent"
      action={
        <Button asChild size="sm" variant="outline">
          <Link to="/admin/site/cookies">Cookie banner settings</Link>
        </Button>
      }
    >
      {status.consentMode === "off"
        ? "The cookie banner is off"
        : "The cookie banner only shows a notice"}
      , so no visitor has said yes to marketing: Meta's pixel doesn't load and
      the server sends Meta, Pinterest and TikTok nothing, Purchase included.
      Set the banner to opt-in and they start for each visitor who says yes.
    </Alert>
  );
}

// Each platform's token, by the variable it's set in.
const tokenVariable: Record<AdPlatform, string> = {
  meta: "META_CAPI_ACCESS_TOKEN",
  pinterest: "PINTEREST_CONVERSIONS_TOKEN",
  tiktok: "TIKTOK_EVENTS_ACCESS_TOKEN",
  ga4: "GA4_API_SECRET",
  sgtm: "SGTM_ENDPOINT",
};

/** On or off, as a tick or a dash. */
function StatusDot({ on }: { on: boolean }) {
  return (
    <span
      className={
        on
          ? "mt-0.5 grid size-4 shrink-0 place-content-center rounded-full bg-success text-white"
          : "mt-0.5 grid size-4 shrink-0 place-content-center rounded-full bg-(--fr-input) text-muted-foreground"
      }
    >
      {on ? <Check className="size-3" /> : <Minus className="size-3" />}
    </span>
  );
}

/** A platform refused its token: sending waits, and nothing is lost. */
function PausedNotice({
  platform,
  paused,
  readOnly,
}: {
  platform: AdPlatform;
  paused: NonNullable<MetaStatus["paused"]>;
  readOnly: boolean;
}) {
  const label = adPlatformLabels[platform];
  const resume = useMutation({
    mutationFn: () =>
      post(
        platform === "meta"
          ? "/api/admin/store/meta/resume"
          : `/api/admin/store/meta/platforms/${platform}/resume`,
        z.unknown(),
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: metaEventsOptions.queryKey,
      });
      toast.success("Sending again");
    },
    onError: (error) => toast.error(error.message),
  });
  return (
    <Alert
      tone="danger"
      title={`${label} refused the token, so sending to ${label} is paused`}
      action={
        readOnly ? undefined : (
          <Button
            size="sm"
            variant="outline"
            loading={resume.isPending}
            onClick={() => resume.mutate()}
          >
            Try again now
          </Button>
        )
      }
    >
      {label} said: {paused.reason || "no reason given"}. Every event is kept
      and goes once it's fixed: a new{" "}
      <code className="font-mono text-[11px]">{tokenVariable[platform]}</code>{" "}
      on the server sends straight away, and after fixing the token's
      permissions in {label}, try again here. Otherwise it tries again at{" "}
      {when(paused.until)}.
    </Alert>
  );
}

function Connection({ status }: { status: MetaStatus }) {
  return (
    <SettingsCard
      find="meta.connection"
      title="Meta"
      description="Meta's keys are set on the server, never here, so nobody can read them from the admin. Each piece works once its variables are set."
    >
      <ul className="grid gap-3">
        {pieces.map((piece) => {
          const on = status[piece.key];
          const missing = piece.needs.filter((name) =>
            status.missing.includes(name),
          );
          return (
            <li key={piece.key} className="flex items-start gap-2.5">
              <StatusDot on={on} />
              <span className="grid gap-0.5">
                <span className="font-[550] text-foreground">
                  {piece.title}: {on ? "on" : "off"}
                </span>
                <span className="text-muted-foreground">{piece.what}</span>
                {!on && missing.length > 0 && <Missing names={missing} />}
              </span>
            </li>
          );
        })}
      </ul>
      <span className="text-[11px] text-muted-foreground">
        Graph API {status.graphVersion}. A site with its own Content Security
        Policy needs connect.facebook.net and www.facebook.com allowed for the
        pixel.
      </span>
    </SettingsCard>
  );
}

/** The variables still to set, as code. */
function Missing({ names }: { names: string[] }) {
  return (
    <span className="text-muted-foreground">
      Set{" "}
      {names.map((name, index) => (
        <span key={name}>
          {index > 0 && (index === names.length - 1 ? " and " : ", ")}
          <code className="font-mono text-[11px] text-foreground">{name}</code>
        </span>
      ))}{" "}
      on the server, then restart it.
    </span>
  );
}

const platformCopy: Record<
  EventPlatform,
  { what: string; test: string; where: string }
> = {
  pinterest: {
    what: "Sends the store's events from the server to Pinterest's Conversions API, with the feed's ids and Pinterest's click id from the ad, so Pinterest matches them to the catalogue. Purchase comes only from Stripe's payment.",
    test: "Pinterest checks each event and answers as it would, without recording it. Take it off when you're done.",
    where:
      "Ads Manager → Conversions → Conversions API makes the token; the ad account's id is in its address.",
  },
  tiktok: {
    what: "Sends ecommerce, SaaS subscription, and soft/lead events from the server to TikTok's Events API, under the pixel's code, with the feed's ids and TikTok's click id from the ad. Purchase and Subscribe come only from Stripe's webhook.",
    test: "From Events Manager → your pixel → Test events. While it's set, events show there as they arrive. Take it off when you're done.",
    where:
      "Events Manager → your pixel → Settings makes the access token; the pixel's code is beside its name.",
  },
  ga4: {
    what: "Sends server-side ecommerce, SaaS subscription, booking, event, and lead conversions to Google Analytics 4's Measurement Protocol, deduplicated with browser window.dataLayer via shared event_id.",
    test: "Sends to GA4's /debug/mp/collect validation endpoint instead of recording live events. Turn it off when you're done.",
    where:
      "Admin → Data streams → your web stream → Measurement Protocol API secrets creates GA4_API_SECRET; the G-… ID is on the stream.",
  },
  sgtm: {
    what: "Forwards enriched canonical and GA4-shaped JSON events server-side to your Server-Side GTM container (e.g. Stape or first-party subdomain) with hashed user data and click IDs.",
    test: "Paste your X-Gtm-Server-Preview header value from GTM Server Preview to inspect live requests. Clear it when done.",
    where:
      "Set SGTM_ENDPOINT to your Server-Side GTM collector URL (and optionally SGTM_PREVIEW_HEADER for debugging).",
  },
};

/** Pinterest's or TikTok's connection, its test mode and its counts. */
function PlatformCard({
  status,
  readOnly,
}: {
  status: EventPlatformStatus;
  readOnly: boolean;
}) {
  const { platform } = status;
  const label = adPlatformLabels[platform];
  const copy = platformCopy[platform];
  const id = useId();
  const [code, setCode] = useState(status.testEventCode);
  const parsed = eventPlatformSettingsInputSchema.safeParse({
    testEventCode: code,
  });
  const save = useMutation({
    mutationFn: (testEventCode: string) =>
      post(
        `/api/admin/store/meta/platforms/${platform}`,
        eventPlatformStatusSchema,
        { testEventCode },
        "PUT",
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: metaEventsOptions.queryKey,
      });
      toast.success("Saved");
    },
    onError: (error) => toast.error(error.message),
  });
  const { counts } = status;
  return (
    <SettingsCard find={platform} title={label} description={copy.what}>
      <span className="flex items-start gap-2.5">
        <StatusDot on={status.connected} />
        <span className="grid gap-0.5">
          <span className="font-[550] text-foreground">
            Server events: {status.connected ? "on" : "off"}
          </span>
          {status.connected ? (
            <span className="text-muted-foreground tabular-nums">
              {counts.sent} sent, {counts.queued} waiting, {counts.failed}{" "}
              failed
            </span>
          ) : (
            <>
              {status.missing.length > 0 && <Missing names={status.missing} />}
              <span className="text-muted-foreground">{copy.where}</span>
            </>
          )}
        </span>
      </span>
      {status.connected &&
        (platform === "pinterest" || platform === "ga4" ? (
          <div className="flex items-start justify-between gap-3">
            <label htmlFor={id} className="grid gap-0.5">
              <span className="text-foreground">
                {platform === "ga4" ? "Debug endpoint" : "Test mode"}
              </span>
              <span className="text-muted-foreground">{copy.test}</span>
            </label>
            <Switch
              id={id}
              checked={status.testEventCode !== ""}
              disabled={readOnly || save.isPending}
              onCheckedChange={(on) =>
                save.mutate(on ? (platform === "ga4" ? "debug" : "test") : "")
              }
            />
          </div>
        ) : (
          <form
            noValidate
            className="grid gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              if (parsed.success && code !== status.testEventCode)
                save.mutate(parsed.data.testEventCode);
            }}
          >
            <Field
              label={`${label}'s test event code`}
              htmlFor={id}
              optional
              hint={copy.test}
              error={
                parsed.success
                  ? null
                  : (parsed.error.issues[0]?.message ?? "Check the code")
              }
            >
              <span className="flex gap-2">
                <Input
                  id={id}
                  value={code}
                  maxLength={40}
                  disabled={readOnly}
                  placeholder="TEST12345"
                  className="max-w-60 font-mono"
                  onChange={(event) => setCode(event.target.value)}
                />
                {!readOnly && (
                  <Button
                    type="submit"
                    variant="outline"
                    aria-label={`Save ${label}'s test event code`}
                    loading={save.isPending}
                    disabled={code === status.testEventCode || !parsed.success}
                  >
                    Save
                  </Button>
                )}
              </span>
            </Field>
          </form>
        ))}
    </SettingsCard>
  );
}

function SettingsForm({
  status,
  readOnly,
}: {
  status: MetaStatus;
  readOnly: boolean;
}) {
  const ids = { code: useId(), ldu: useId() };
  const initial = {
    testEventCode: status.testEventCode,
    limitedDataUse: status.limitedDataUse,
  };
  const [draft, setDraft] = useState(initial);
  const parsed = metaSettingsInputSchema.safeParse(draft);
  const changed =
    draft.testEventCode !== initial.testEventCode ||
    draft.limitedDataUse !== initial.limitedDataUse;
  const save = useMutation({
    mutationFn: () =>
      post("/api/admin/store/meta", metaStatusSchema, draft, "PUT"),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: metaEventsOptions.queryKey,
      });
      void refreshFeeds();
      toast.success("Saved");
    },
    onError: (error) => toast.error(error.message),
  });
  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (parsed.success && changed) save.mutate();
      }}
    >
      <SettingsCard
        find="meta"
        title="Meta's settings"
        description="How Meta's events are sent. The pixel and the server both follow these."
      >
        <Field
          label="Test event code"
          htmlFor={ids.code}
          optional
          hint="From Events Manager → Test events. While it's set, events show there as they arrive. Take it off when you're done."
          error={
            parsed.success
              ? null
              : (parsed.error.issues[0]?.message ?? "Check the code")
          }
        >
          <Input
            id={ids.code}
            value={draft.testEventCode}
            maxLength={40}
            disabled={readOnly}
            placeholder="TEST12345"
            className="max-w-60 font-mono"
            onChange={(event) =>
              setDraft((current) => ({
                ...current,
                testEventCode: event.target.value,
              }))
            }
          />
        </Field>
        <div className="flex items-start justify-between gap-3">
          <label htmlFor={ids.ldu} className="grid gap-0.5">
            <span className="text-foreground">Limited Data Use</span>
            <span className="text-muted-foreground">
              Asks Meta to limit how it uses events, by the visitor's location,
              for US state privacy laws such as California's. Pinterest's and
              TikTok's events ask for the same.
            </span>
          </label>
          <Switch
            id={ids.ldu}
            checked={draft.limitedDataUse}
            disabled={readOnly}
            onCheckedChange={(limitedDataUse) =>
              setDraft((current) => ({ ...current, limitedDataUse }))
            }
          />
        </div>
        {!readOnly && (
          <span className="flex justify-end gap-2">
            {changed && (
              <Button
                type="button"
                variant="ghost"
                onClick={() => setDraft(initial)}
              >
                Discard
              </Button>
            )}
            <Button
              type="submit"
              loading={save.isPending}
              disabled={!changed || !parsed.success}
            >
              Save
            </Button>
          </span>
        )}
      </SettingsCard>
    </form>
  );
}

function FirstPartyTrackingCard({ proxy }: { proxy?: TrackingProxyStatus }) {
  const posthogOn = proxy?.posthog ?? false;
  const gtmOn = proxy?.gtm ?? false;
  const ga4On = proxy?.ga4 ?? false;
  const scriptsOn = gtmOn || ga4On;
  return (
    <SettingsCard
      find="tracking.proxy"
      title="First-party tracking & proxy"
      description="Browser and server events run through your own domain so GTM, GA4, PostHog and ad conversions stay reliable and respect cookie consent."
    >
      <ul className="grid gap-3">
        <li className="flex items-start gap-2.5">
          <StatusDot on />
          <span className="grid gap-0.5">
            <span className="font-[550] text-foreground">
              window.dataLayer &amp; Google Consent Mode v2: on
            </span>
            <span className="text-muted-foreground">
              Every browser event, store ecommerce milestone and consent update
              pushes cleanly to{" "}
              <code className="font-mono text-[11px] text-foreground">
                window.dataLayer
              </code>{" "}
              with a shared{" "}
              <code className="font-mono text-[11px] text-foreground">
                event_id
              </code>{" "}
              for deduplication.
            </span>
          </span>
        </li>
        <li className="flex items-start gap-2.5">
          <StatusDot on />
          <span className="grid gap-0.5">
            <span className="font-[550] text-foreground">
              First-party conversion collector: on
            </span>
            <span className="text-muted-foreground">
              Browser conversions post to{" "}
              <code className="font-mono text-[11px] text-foreground">
                {proxy?.collectPath ?? "/api/t/collect"}
              </code>{" "}
              on your own origin, queueing copies for every connected platform
              without third-party ad-tracker URLs.
            </span>
          </span>
        </li>
        <li className="flex items-start gap-2.5">
          <StatusDot on={posthogOn} />
          <span className="grid gap-0.5">
            <span className="font-[550] text-foreground">
              PostHog reverse proxy: {posthogOn ? "on" : "off"}
            </span>
            <span className="text-muted-foreground">
              Allowlisted proxy at{" "}
              <code className="font-mono text-[11px] text-foreground">
                /api/t/ph/*
              </code>{" "}
              (strips session cookies and enforces cookie consent server-side)
              {proxy?.posthogHost
                ? ` forwarding to ${proxy.posthogHost}.`
                : "."}
            </span>
            {!posthogOn && <Missing names={["POSTHOG_PROJECT_KEY"]} />}
          </span>
        </li>
        <li className="flex items-start gap-2.5">
          <StatusDot on={scriptsOn} />
          <span className="grid gap-0.5">
            <span className="font-[550] text-foreground">
              First-party GTM / GA4 script proxy: {scriptsOn ? "on" : "off"}
            </span>
            <span className="text-muted-foreground">
              Serves{" "}
              <code className="font-mono text-[11px] text-foreground">
                /api/t/gtm.js
              </code>{" "}
              {proxy?.sgtmScriptProxy ? "(via your Server-Side GTM host) " : ""}
              and{" "}
              <code className="font-mono text-[11px] text-foreground">
                /api/t/gtag.js
              </code>{" "}
              first-party once tracking is allowed.
            </span>
            {!scriptsOn && (
              <Missing names={["GTM_CONTAINER_ID", "GA4_MEASUREMENT_ID"]} />
            )}
          </span>
        </li>
      </ul>
    </SettingsCard>
  );
}

const eventColumn = createDataTableColumnHelper<MetaEventRow>();

const eventColumns = [
  eventColumn.accessor("platform", {
    header: "Platform",
    cell: (info) => (
      <span className="text-muted-foreground">
        {adPlatformLabels[info.getValue()]}
      </span>
    ),
  }),
  eventColumn.accessor("eventName", {
    header: "Event",
    cell: (info) => {
      const event = info.row.original;
      return (
        <span className="font-[550] text-foreground">
          {event.eventName}
          {event.test && (
            <Badge variant="outline" className="ml-2">
              Test
            </Badge>
          )}
        </span>
      );
    },
  }),
  eventColumn.accessor("status", {
    header: "Status",
    cell: (info) => {
      const event = info.row.original;
      return (
        <>
          <Badge variant={statusBadge[event.status]}>
            {statusLabel[event.status]}
          </Badge>
          {event.lastError && (
            <span
              className="mt-0.5 block max-w-72 truncate text-muted-foreground"
              title={event.lastError}
            >
              {event.lastError}
            </span>
          )}
        </>
      );
    },
  }),
  eventColumn.accessor((row) => row.contentIds.join(", "), {
    id: "contentIds",
    header: "content_ids",
    cell: (info) => {
      const joined = info.getValue();
      return (
        <span
          className="block max-w-44 truncate font-mono text-[11px]"
          title={joined}
        >
          {joined}
        </span>
      );
    },
  }),
  eventColumn.accessor((row) => row.value ?? -1, {
    id: "value",
    header: "Value",
    cell: (info) => {
      const event = info.row.original;
      return (
        <span className="block text-right tabular-nums">
          {event.value !== null && event.currency
            ? `${event.value.toFixed(2)} ${event.currency}`
            : ""}
        </span>
      );
    },
  }),
  eventColumn.accessor((row) => row.sentAt ?? row.createdAt, {
    id: "when",
    header: "When",
    cell: (info) => (
      <span className="text-muted-foreground tabular-nums">
        {when(info.getValue())}
      </span>
    ),
  }),
];

function RecentEventsTable({ events }: { events: MetaEventRow[] }) {
  const [platformFilter, setPlatformFilter] = useState<string>("all");
  const filtered = useMemo(
    () =>
      platformFilter === "all"
        ? events
        : events.filter((event) => event.platform === platformFilter),
    [events, platformFilter],
  );
  return (
    <DataTable
      data={filtered}
      columns={eventColumns}
      getRowId={(row) => row.id}
      pageSize={10}
      dense
      ariaLabel="Recent server conversion events"
      searchPlaceholder="Filter events, IDs, errors..."
      globalFilterFn={(row, query) =>
        adPlatformLabels[row.platform].toLowerCase().includes(query) ||
        row.eventName.toLowerCase().includes(query) ||
        row.status.toLowerCase().includes(query) ||
        row.eventId.toLowerCase().includes(query) ||
        row.contentIds.some((id) => id.toLowerCase().includes(query)) ||
        (row.lastError?.toLowerCase().includes(query) ?? false)
      }
      toolbar={
        <Select value={platformFilter} onValueChange={setPlatformFilter}>
          <SelectTrigger
            aria-label="Filter by platform"
            className="h-8 w-40 text-[12px]"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All platforms</SelectItem>
            {adPlatforms.map((platform) => (
              <SelectItem key={platform} value={platform}>
                {adPlatformLabels[platform]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      }
    />
  );
}

export default function AdminMetaEventsPage() {
  const readOnly = useReadOnly();
  const query = useQuery({ ...metaEventsOptions, refetchInterval: 15_000 });
  const data = query.data;
  // Every platform's events, together.
  const totals = { sent: 0, queued: 0, failed: 0 };
  for (const counts of [
    data?.counts,
    ...(data?.platforms.map((each) => each.counts) ?? []),
  ])
    if (counts)
      for (const key of ["sent", "queued", "failed"] as const)
        totals[key] += counts[key];
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex h-12.75 shrink-0 items-center gap-2 border-border border-b px-2.5">
        <Button asChild variant="ghost" size="icon" aria-label="All feeds">
          <Link to="/admin/store/feeds">
            <ArrowLeft />
          </Link>
        </Button>
        <h1 className="truncate font-[550] text-[12px] text-foreground">
          Ad platforms' events
        </h1>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto grid w-full max-w-200 gap-7.5 px-5 pt-8 pb-20">
          {query.isError ? (
            <QueryError error={query.error} retry={() => query.refetch()} />
          ) : query.isPending || !data ? (
            <Loading />
          ) : (
            <>
              <MetaConsentNotice status={data.status} />
              {data.status.paused && (
                <PausedNotice
                  platform="meta"
                  paused={data.status.paused}
                  readOnly={readOnly}
                />
              )}
              {data.platforms.map(
                (each) =>
                  each.paused && (
                    <PausedNotice
                      key={each.platform}
                      platform={each.platform}
                      paused={each.paused}
                      readOnly={readOnly}
                    />
                  ),
              )}
              <div className="grid grid-cols-3 gap-2.5">
                <Tile label="Sent" value={totals.sent} />
                <Tile label="Waiting" value={totals.queued} />
                <Tile label="Failed" value={totals.failed} />
              </div>
              <FirstPartyTrackingCard proxy={data.proxy} />
              <Connection status={data.status} />
              <SettingsForm
                key={`${data.status.testEventCode}-${data.status.limitedDataUse}`}
                status={data.status}
                readOnly={readOnly}
              />
              {data.platforms.map((each) => (
                <PlatformCard
                  key={`${each.platform}-${each.testEventCode}`}
                  status={each}
                  readOnly={readOnly}
                />
              ))}
              <SettingsCard
                title="Recent events"
                description="The last 50 the server sent or tried to, every platform's, newest first. Browser tags and window.dataLayer share the same event_id so platforms count each conversion once."
              >
                {data.events.length === 0 ? (
                  <p className="text-muted-foreground">
                    {!data.status.events &&
                    !data.platforms.some((each) => each.connected)
                      ? "None: the server sends events once a platform's variables are set."
                      : data.status.consentMode !== "opt-in"
                        ? "None: the platforms wait for the cookie banner to ask for consent."
                        : "None yet. They start when a visitor who said yes interacts with the site or store."}
                  </p>
                ) : (
                  <RecentEventsTable events={data.events} />
                )}
              </SettingsCard>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
