/*
 * A message to an event's attendees (PRD 147, part C2), designed on the
 * canvas full window, like a campaign. Who gets it (every attendee, some
 * tiers, who was or wasn't let in) is its own setting in the right panel,
 * counted as it changes. Send goes through the newsletter's provider, once;
 * a sent message is only looked at, with its results.
 */
import { useEditor } from "@craftjs/core";
import {
  type AdminCommunityEvent,
  type EventMessage,
  type EventMessageAudience,
  type EventMessageUpdate,
  eventMessageLimits,
  eventMessageSchema,
  eventMessageSlots,
} from "@repo/contracts";
import {
  Alert,
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  PanelSection,
  toast,
} from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "@tanstack/react-router";
import { Send } from "lucide-react";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { Loading, QueryError } from "../../components/query-state";
import { api } from "../../lib/api";
import { queryClient } from "../../lib/query-client";
import { useReadOnly } from "../admin/export-link";
import { adminEventsOptions } from "../community/queries";
import { useVariantChrome } from "../editor/editor";
import {
  messageApi,
  messageOptions,
  messagesKey,
  previewMessage,
  reachOptions,
  saveMessage,
  sendMessage,
  testMessage,
} from "../events/messages/queries";
import { count, people, when } from "../newsletter/admin/shared";
import { sendingOptions } from "../newsletter/queries";
import { clash, useSerial } from "./autosave";
import { firstNameVariable } from "./canvas";
import {
  EmailEditor,
  type EmailEditorSpec,
  type EmailGo,
} from "./email-editor";
import { eventFieldVariables, useMessageEventFields } from "./event-fields";

/** Why nothing changes here, or null. */
function readOnlyOf(message: EventMessage): string | null {
  if (message.status === "draft") return null;
  return message.status === "sending"
    ? "It's sending, so it stays as it goes."
    : "It's been sent, so it stays as it went.";
}

/** Who it goes to, in words: "Everyone with a VIP ticket who came". */
function audienceWords(
  audience: EventMessageAudience,
  tiers: { id: string; name: string }[],
) {
  const names = audience.tierIds
    .map((id) => tiers.find((tier) => tier.id === id)?.name)
    .filter(Boolean);
  const who = names.length
    ? `Everyone with a ${names.join(" or ")} ticket`
    : "Every attendee";
  if (audience.in === "yes") return `${who} who was let in`;
  if (audience.in === "no") return `${who} who wasn't let in`;
  return who;
}

/** The same words inside a sentence: only its first letter goes down, so a
 * tier's own name keeps its capitals ("everyone with a VIP ticket"). */
const midSentence = (words: string) =>
  words.charAt(0).toLowerCase() + words.slice(1);

function Problem({
  error,
  retry,
  message,
  back,
}: {
  error?: unknown;
  retry?: () => void;
  message?: string;
  back: ReactNode;
}) {
  return (
    <main
      id="main-content"
      className="grid h-dvh place-content-center gap-2.5 bg-panel text-center"
    >
      {error ? (
        <QueryError
          error={error as Error}
          retry={retry ?? (() => window.location.reload())}
        />
      ) : (
        <p className="max-w-110 leading-[1.5]">{message}</p>
      )}
      {back}
    </main>
  );
}

export function EventMessagePage() {
  const { eventId = "", messageId = "" } = useParams({ strict: false }) as {
    eventId?: string;
    messageId?: string;
  };
  const message = useQuery({
    ...messageOptions(eventId, messageId),
    staleTime: 0,
  });
  const events = useQuery(adminEventsOptions);
  const back = (
    <Link
      to="/admin/events/$eventId"
      params={{ eventId }}
      search={{ tab: "people" }}
    >
      Back to the event
    </Link>
  );
  if (message.isPending || events.isPending) return <Loading page />;
  if (message.error || !message.data)
    return (
      <Problem
        error={message.error}
        retry={() => message.refetch()}
        back={back}
      />
    );
  if (events.error || !events.data)
    return (
      <Problem
        error={events.error}
        retry={() => events.refetch()}
        back={back}
      />
    );
  const event = events.data.events.find((each) => each.id === eventId);
  if (!event)
    return <Problem message="This event isn't here any more." back={back} />;
  return (
    <EventMessageEditor key={messageId} initial={message.data} event={event} />
  );
}

function EventMessageEditor({
  initial,
  event,
}: {
  initial: EventMessage;
  event: AdminCommunityEvent;
}) {
  const navigate = useNavigate();
  const options = messageOptions(event.id, initial.id);
  const key = options.queryKey;
  // While it sends, the counts move: read again until it's done.
  const live =
    useQuery({
      ...options,
      refetchInterval: (query) =>
        query.state.data?.status === "sending" ? 3000 : false,
    }).data ?? initial;
  const sending = useQuery(sendingOptions);
  const viewer = useReadOnly();
  const serial = useSerial();
  const base = useRef(initial.updatedAt);
  const latest = useRef(initial);
  const refreshList = () =>
    void queryClient.invalidateQueries({
      queryKey: [...messagesKey(event.id), "list"],
    });
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, as it closes
  useEffect(
    () => () => {
      queryClient.setQueryData(key, latest.current);
      refreshList();
    },
    [],
  );
  const put = useCallback(
    (patch: Omit<EventMessageUpdate, "baseUpdatedAt">, show = false) =>
      serial(async () => {
        try {
          const next = await saveMessage(event.id, initial.id, {
            ...patch,
            baseUpdatedAt: base.current,
          });
          base.current = next.updatedAt;
          latest.current = next;
          if (show) queryClient.setQueryData(key, next);
          return next;
        } catch (error) {
          throw clash(error);
        }
      }),
    [serial, event.id, initial.id, key],
  );
  const adopt = (next: EventMessage) => {
    base.current = next.updatedAt;
    latest.current = next;
    queryClient.setQueryData(key, next);
    refreshList();
  };
  const sent = live.status !== "draft";
  const reason = `You're getting this because you have a place at ${event.title}.`;
  // The reader's first name and the event's fields (PRD 155, part E).
  const fields = useMessageEventFields(event);
  const variables = useMemo(
    () => [firstNameVariable, ...eventFieldVariables(fields)],
    [fields],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: adopt reads refs
  const spec = useMemo<EmailEditorSpec>(
    () => ({
      kind: "event",
      id: `event-message-${initial.id}`,
      name: live.subject || "A message to attendees",
      initial: {
        design: initial.design,
        subject: initial.subject,
        preheader: initial.preheader,
        updatedAt: initial.updatedAt,
      },
      readOnly: readOnlyOf(live),
      backLabel: "Back to the event",
      back: async () => {
        await serial(() => Promise.resolve());
        queryClient.setQueryData(key, latest.current);
        await navigate({
          to: "/admin/events/$eventId",
          params: { eventId: event.id },
          search: { tab: "people" },
        });
      },
      save: async (patch) => {
        await put(patch);
      },
      reload: async () => {
        const fresh = await api(
          messageApi(event.id, initial.id),
          eventMessageSchema,
        );
        adopt(fresh);
        return {
          design: fresh.design,
          subject: fresh.subject,
          preheader: fresh.preheader,
          updatedAt: fresh.updatedAt,
        };
      },
      conflict:
        "This message changed elsewhere (an agent or another tab may have saved it).",
      preview: (draft) => previewMessage(event.id, draft),
      test: () =>
        testMessage(event.id, initial.id).then((result) =>
          result.sentTo.join(", "),
        ),
      testBlocked: sending.data?.blocked ?? null,
      limits: {
        subject: eventMessageLimits.subject,
        preheader: eventMessageLimits.preheader,
      },
      envelope: true,
      footer: { reason, links: [{ href: "#", label: "Unsubscribe" }] },
      variables,
      slots: eventMessageSlots,
      settings: (
        <PanelSection title="Who gets it">
          <WhoGetsIt
            eventId={event.id}
            audience={live.audience}
            disabled={sent || viewer}
            counting={!sent}
            onChange={(audience) =>
              void put({ audience }, true).catch((error: Error) =>
                toast.error(error.message),
              )
            }
          />
        </PanelSection>
      ),
      tabs: sent
        ? [
            {
              value: "results",
              label: "Results",
              content: (
                <div className="px-2.5 py-3">
                  <Results message={live} />
                </div>
              ),
            },
          ]
        : [],
      tab: sent ? "results" : undefined,
      primary: (go) =>
        viewer || sent ? null : (
          <SendPrimary go={go} event={event} message={live} onSent={adopt} />
        ),
    }),
    [
      live,
      sending.data?.blocked,
      sent,
      put,
      navigate,
      initial,
      viewer,
      event,
      variables,
    ],
  );
  return <EmailEditor spec={spec} />;
}

/** The tiers and the door: who it goes to, counted as it changes. */
function WhoGetsIt({
  eventId,
  audience,
  disabled,
  counting,
  onChange,
}: {
  eventId: string;
  audience: EventMessageAudience;
  disabled: boolean;
  counting: boolean;
  onChange: (audience: EventMessageAudience) => void;
}) {
  const id = useId();
  const reach = useQuery(reachOptions(eventId, audience));
  const tiers = reach.data?.tiers ?? [];
  const doors = [
    { value: null, label: "Anyone" },
    { value: "yes", label: "Only who was let in" },
    { value: "no", label: "Only who wasn't let in" },
  ] as const;
  return (
    <div className="grid gap-3 px-2.5 pb-2" data-event-message-audience>
      <p className="text-muted-foreground leading-[1.5]">
        Everyone with a valid ticket or a place, through the newsletter's
        sending. Each address gets it once, with a link to stop messages about
        this event.
      </p>
      {tiers.length > 0 && (
        <fieldset className="grid gap-1.5">
          <legend className="mb-1.5 font-[550] text-foreground">Tickets</legend>
          <span className="text-muted-foreground">
            None ticked is everyone, registrations too.
          </span>
          {tiers.map((tier) => (
            <div key={tier.id} className="flex items-center gap-2">
              <Checkbox
                id={`${id}-${tier.id}`}
                checked={audience.tierIds.includes(tier.id)}
                disabled={disabled}
                onCheckedChange={(on) =>
                  onChange({
                    ...audience,
                    tierIds: on
                      ? [...audience.tierIds, tier.id]
                      : audience.tierIds.filter((each) => each !== tier.id),
                  })
                }
              />
              <label htmlFor={`${id}-${tier.id}`} className="text-foreground">
                {tier.name}
              </label>
            </div>
          ))}
        </fieldset>
      )}
      <fieldset className="grid gap-1.5">
        <legend className="mb-1.5 font-[550] text-foreground">
          At the door
        </legend>
        {doors.map((door) => (
          <label
            key={door.label}
            className="flex items-center gap-2 text-foreground"
          >
            <input
              type="radio"
              name={`${id}-in`}
              checked={audience.in === door.value}
              disabled={disabled}
              onChange={() => onChange({ ...audience, in: door.value })}
            />
            {door.label}
          </label>
        ))}
      </fieldset>
      {counting && (
        <div
          className="grid gap-1 rounded-md bg-(--fr-input) px-3 py-2.5"
          aria-live="polite"
          data-event-message-reach
        >
          {reach.isError ? (
            <span className="text-destructive">{reach.error.message}</span>
          ) : !reach.data ? (
            <span className="text-muted-foreground">Counting…</span>
          ) : (
            <>
              <span className="font-[650] text-[15px] text-foreground">
                Goes to {people(reach.data.people)}
              </span>
              <span className="text-muted-foreground leading-[1.5]">
                {audienceWords(audience, tiers)}.
                {reach.data.left > 0
                  ? ` ${count(reach.data.left)} left out: they stopped this event's messages, or their address bounced.`
                  : ""}
              </span>
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** How it went: sent, skipped and failed. */
function Results({ message }: { message: EventMessage }) {
  const rows = [
    { label: "Sent", value: message.sent },
    {
      label: "Skipped",
      value: message.skipped,
      hint: "Suppressed, stopped this event's messages, or refused.",
    },
    { label: "Failed", value: message.failed },
  ];
  return (
    <section className="grid gap-3" data-event-message-results>
      <p className="text-muted-foreground leading-[1.5]">
        {message.status === "sending"
          ? `Sending to ${people(message.recipients)}…`
          : `Sent to ${people(message.recipients)}${message.sentAt ? ` on ${when(message.sentAt)}` : ""}${message.sentBy ? ` by ${message.sentBy}` : ""}.`}
      </p>
      <dl className="grid gap-2">
        {rows.map((row) => (
          <div key={row.label} className="grid gap-0.5">
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-foreground">{row.label}</dt>
              <dd className="font-[650] text-foreground tabular-nums">
                {count(row.value)}
              </dd>
            </div>
            {row.hint && (
              <span className="text-muted-foreground">{row.hint}</span>
            )}
          </div>
        ))}
      </dl>
    </section>
  );
}

/** Send: everything saved and checked, then who it goes to, then once. */
function SendPrimary({
  go,
  event,
  message,
  onSent,
}: {
  go: EmailGo;
  event: AdminCommunityEvent;
  message: EventMessage;
  onSent: (next: EventMessage) => void;
}) {
  const chrome = useVariantChrome();
  const { actions } = useEditor();
  const [saved, setSaved] = useState<EventMessage | null>(null);
  const [busy, setBusy] = useState(false);
  const start = async () => {
    setBusy(true);
    try {
      if (!(await go.ready())) return;
      setSaved(await api(messageApi(event.id, message.id), eventMessageSchema));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Try again.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Button disabled={busy} onClick={() => void start()}>
        <Send />
        Send
      </Button>
      {saved && (
        <SendDialog
          event={event}
          saved={saved}
          onClose={() => setSaved(null)}
          onAudience={() => {
            setSaved(null);
            actions.selectNode();
            chrome.sheet("right");
          }}
          onSent={(next) => {
            onSent(next);
            toast.success(`Sent. It's going to ${people(next.recipients)}.`);
            chrome.setTab("results");
            chrome.sheet("left");
          }}
        />
      )}
    </>
  );
}

function SendDialog({
  event,
  saved,
  onClose,
  onAudience,
  onSent,
}: {
  event: AdminCommunityEvent;
  saved: EventMessage;
  onClose: () => void;
  onAudience: () => void;
  onSent: (next: EventMessage) => void;
}) {
  const reach = useQuery({
    ...reachOptions(event.id, saved.audience),
    staleTime: 0,
  });
  const sending = useQuery({ ...sendingOptions, staleTime: 0 });
  const test = useMutation({
    mutationFn: () => testMessage(event.id, saved.id),
  });
  const send = useMutation({
    mutationFn: () => sendMessage(event.id, saved.id, saved.updatedAt),
    onSuccess: (next) => {
      onClose();
      onSent(next);
    },
  });
  const blocked = sending.data?.blocked ?? null;
  const paused = sending.data?.health.paused ?? null;
  const total = reach.data?.people ?? 0;
  const ready =
    !!reach.data &&
    !!sending.data &&
    !reach.isFetching &&
    !sending.isFetching &&
    !blocked &&
    total > 0;
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <div className="grid gap-1">
          <DialogTitle>Send to the attendees</DialogTitle>
          <DialogDescription>
            It goes to these people's inboxes, once. You can't unsend it.
          </DialogDescription>
        </div>
        <section className="grid gap-2" aria-labelledby="message-send-to">
          <h3 id="message-send-to" className="font-[550] text-foreground">
            Goes to
          </h3>
          {reach.isError ? (
            <p className="text-destructive">{reach.error.message}</p>
          ) : !reach.data ? (
            <p className="text-muted-foreground">Counting…</p>
          ) : (
            <p className="text-foreground leading-[1.5]">
              <strong className="font-[650]">{people(total)}</strong>:{" "}
              {midSentence(audienceWords(saved.audience, reach.data.tiers))} at{" "}
              {event.title}.
              {reach.data.left > 0 &&
                ` ${count(reach.data.left)} left out: they stopped this event's messages, or their address bounced.`}{" "}
              <button
                type="button"
                className="underline underline-offset-2"
                onClick={onAudience}
              >
                Change who gets it
              </button>
            </p>
          )}
          {reach.data && total === 0 && (
            <p className="text-muted-foreground">
              Nobody can get it yet: change who gets it, or wait for people to
              register.
            </p>
          )}
        </section>
        {blocked && (
          <Alert tone="warning" title="It can't send yet">
            {blocked} Fix it in Newsletter → Sending.
          </Alert>
        )}
        {paused && !blocked && (
          <Alert tone="danger" title="Sending is paused">
            {paused.reason} It's queued until you resume sending.
          </Alert>
        )}
        <section className="grid gap-2" aria-labelledby="message-send-test">
          <h3 id="message-send-test" className="font-[550] text-foreground">
            Send a test
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              loading={test.isPending}
              disabled={!!blocked}
              onClick={() => test.mutate()}
            >
              <Send />
              Send a test
            </Button>
            <span className="text-muted-foreground" aria-live="polite">
              {test.data
                ? `Sent to ${test.data.sentTo.join(", ")}.`
                : test.isError
                  ? null
                  : "Goes to you, with “[Test]” before the subject."}
            </span>
          </div>
          {test.isError && (
            <p role="alert" className="text-destructive">
              {test.error.message}
            </p>
          )}
        </section>
        {send.isError && (
          <Alert tone="danger" title="It didn't send">
            {send.error.message}
          </Alert>
        )}
        <DialogFooter>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={!ready}
            loading={send.isPending}
            onClick={() => send.mutate()}
          >
            <Send />
            {reach.data ? `Send to ${people(total)}` : "Send"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
