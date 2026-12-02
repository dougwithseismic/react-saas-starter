/*
 * Admin → Store → Feeds → Events (PRD 103, part A): whether Meta's pixel,
 * Conversions API and catalogue are connected (and, by name, the server's
 * variables still to set), whether the cookie banner can give the yes Meta
 * needs, a pause after Meta refused the token, the test-event code and
 * Limited Data Use, and the last events sent to Meta with what happened to
 * each.
 */
import {
  type MetaEventRow,
  type MetaEventStatus,
  type MetaStatus,
  metaSettingsInputSchema,
  metaStatusSchema,
} from "@repo/contracts";
import {
  Alert,
  Badge,
  Button,
  Field,
  Input,
  SettingsCard,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  toast,
} from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowLeft, Check, Minus } from "lucide-react";
import { useId, useState } from "react";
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
 * Meta needs a visitor's yes, and only the banner on opt-in asks for one:
 * off, or a notice, leaves Meta off for everyone.
 */
export function MetaConsentNotice({ status }: { status: MetaStatus }) {
  if (status.consentMode === "opt-in") return null;
  return (
    <Alert
      tone="warning"
      title="Meta stays off until the cookie banner asks for consent"
      action={
        <Button asChild size="sm" variant="outline">
          <Link to="/admin/site/cookies">Cookie banner settings</Link>
        </Button>
      }
    >
      {status.consentMode === "off"
        ? "The cookie banner is off"
        : "The cookie banner only shows a notice"}
      , so no visitor has said yes to marketing: the pixel doesn't load and the
      server sends Meta nothing, Purchase included. Set the banner to opt-in and
      Meta starts for each visitor who says yes.
    </Alert>
  );
}

/** Meta refused the token: sending waits, and nothing is lost. */
function PausedNotice({
  paused,
  readOnly,
}: {
  paused: NonNullable<MetaStatus["paused"]>;
  readOnly: boolean;
}) {
  const resume = useMutation({
    mutationFn: () => post("/api/admin/store/meta/resume", metaStatusSchema),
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
      title="Meta refused the token, so sending is paused"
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
      Meta said: {paused.reason || "no reason given"}. Every event is kept and
      goes once it's fixed: a new{" "}
      <code className="font-mono text-[11px]">META_CAPI_ACCESS_TOKEN</code> on
      the server sends straight away, and after fixing the token's permissions
      in Meta, try again here. Otherwise it tries again at {when(paused.until)}.
    </Alert>
  );
}

function Connection({ status }: { status: MetaStatus }) {
  return (
    <SettingsCard
      title="Connection"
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
              <span
                className={
                  on
                    ? "mt-0.5 grid size-4 shrink-0 place-content-center rounded-full bg-success text-white"
                    : "mt-0.5 grid size-4 shrink-0 place-content-center rounded-full bg-(--fr-input) text-muted-foreground"
                }
              >
                {on ? (
                  <Check className="size-3" />
                ) : (
                  <Minus className="size-3" />
                )}
              </span>
              <span className="grid gap-0.5">
                <span className="font-[550] text-foreground">
                  {piece.title}: {on ? "on" : "off"}
                </span>
                <span className="text-muted-foreground">{piece.what}</span>
                {!on && missing.length > 0 && (
                  <span className="text-muted-foreground">
                    Set{" "}
                    {missing.map((name, index) => (
                      <span key={name}>
                        {index > 0 && " and "}
                        <code className="font-mono text-[11px] text-foreground">
                          {name}
                        </code>
                      </span>
                    ))}{" "}
                    on the server, then restart it.
                  </span>
                )}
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
        title="Settings"
        description="How events are sent. The pixel and the server both follow these."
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
              for US state privacy laws such as California's.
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

function EventRow({ event }: { event: MetaEventRow }) {
  return (
    <TableRow>
      <TableCell className="font-[550] text-foreground">
        {event.eventName}
        {event.test && (
          <Badge variant="outline" className="ml-2">
            Test
          </Badge>
        )}
      </TableCell>
      <TableCell>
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
      </TableCell>
      <TableCell
        className="max-w-48 truncate font-mono text-[11px] max-md:hidden"
        title={event.contentIds.join(", ")}
      >
        {event.contentIds.join(", ")}
      </TableCell>
      <TableCell className="text-right tabular-nums max-sm:hidden">
        {event.value !== null && event.currency
          ? `${event.value.toFixed(2)} ${event.currency}`
          : ""}
      </TableCell>
      <TableCell className="text-muted-foreground tabular-nums">
        {when(event.sentAt ?? event.createdAt)}
      </TableCell>
    </TableRow>
  );
}

export default function AdminMetaEventsPage() {
  const readOnly = useReadOnly();
  const query = useQuery({ ...metaEventsOptions, refetchInterval: 15_000 });
  const data = query.data;
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex h-12.75 shrink-0 items-center gap-2 border-border border-b px-2.5">
        <Button asChild variant="ghost" size="icon" aria-label="All feeds">
          <Link to="/admin/store/feeds">
            <ArrowLeft />
          </Link>
        </Button>
        <h1 className="truncate font-[550] text-[12px] text-foreground">
          Meta's events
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
                <PausedNotice paused={data.status.paused} readOnly={readOnly} />
              )}
              <Connection status={data.status} />
              <SettingsForm
                key={`${data.status.testEventCode}-${data.status.limitedDataUse}`}
                status={data.status}
                readOnly={readOnly}
              />
              <div className="grid grid-cols-3 gap-2.5">
                <Tile label="Sent" value={data.counts.sent} />
                <Tile label="Waiting" value={data.counts.queued} />
                <Tile label="Failed" value={data.counts.failed} />
              </div>
              <SettingsCard
                title="Recent events"
                description="The last 50 the server sent or tried to, newest first. The pixel sends the same events with the same ids from the browser, and Meta counts each once."
              >
                {data.events.length === 0 ? (
                  <p className="text-muted-foreground">
                    {!data.status.events
                      ? "None: the Conversions API is off until its variables are set."
                      : data.status.consentMode !== "opt-in"
                        ? "None: Meta waits for the cookie banner to ask for consent."
                        : "None yet. They start when a visitor who said yes views a product."}
                  </p>
                ) : (
                  <div className="-mx-3.25 overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Event</TableHead>
                          <TableHead>Status</TableHead>
                          <TableHead className="max-md:hidden">
                            content_ids
                          </TableHead>
                          <TableHead className="text-right max-sm:hidden">
                            Value
                          </TableHead>
                          <TableHead>When</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {data.events.map((event) => (
                          <EventRow key={event.id} event={event} />
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </SettingsCard>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
