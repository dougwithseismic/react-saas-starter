/*
 * The door page (PRD 147, part C1), /door/<event id> for an admin and
 * /door/<staff link> for door staff, made for a phone held at the door:
 * live counts at the top, then Scan (the camera reads a ticket's QR code,
 * or a door code typed in), Find (by the holder's name) and Sell (a ticket
 * paid at the door in cash or on the venue's card reader). Every scan says
 * at once whether to let them in; each ticket is admitted once, and a
 * second phone is told when and by whom. It keeps working offline, with
 * scans kept on the phone and sent when the connection's back; a sale
 * needs the connection, so the place is really there when it's made.
 *
 * The read-only demo sees the page with names hidden and can't let anyone
 * in or sell (the server refuses it too).
 */
import {
  type DoorPayment,
  type DoorSale,
  type DoorScanResult,
  type DoorState,
  type DoorTicket,
  doorLimits,
  doorPath,
  doorPaymentLabels,
  eventClock,
  eventShortDay,
  formatPrice,
  isDoorLink,
  ticketLimits,
} from "@repo/contracts";
import {
  Alert,
  Badge,
  Button,
  CheckboxField,
  EmptyState,
  Field,
  Input,
  Progress,
  Segmented,
  SegmentedItem,
  Spinner,
} from "@repo/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Link,
  useNavigate,
  useParams,
  useSearch,
} from "@tanstack/react-router";
import {
  CircleAlert,
  CircleCheck,
  CircleX,
  DoorOpen,
  Minus,
  Plus,
  RefreshCw,
  Search,
  Undo2,
  WifiOff,
} from "lucide-react";
import { type FormEvent, useEffect, useId, useState } from "react";
import { ApiError } from "../../../lib/auth-client";
import { MoneyInput } from "../../store/admin/shared";
import { sellAtDoor } from "../queries";
import { Scanner } from "./scanner";
import type { DoorTab } from "./search";
import {
  addTickets,
  findByCode,
  hashToken,
  outcomeOf,
  scanKey,
  searchTickets,
  staffName,
  tokenOfScan,
  withQueue,
} from "./store";
import { type Door, doorKey, useDoor } from "./use-door";

type Banner =
  | {
      kind: "scan";
      key: string;
      ticket: DoorTicket | null;
      result: DoorScanResult;
      at: string | null;
      by: string | null;
      note?: string;
    }
  | { kind: "sold"; sale: DoorSale; tier: string; payment: DoorPayment };

const resultWords: Record<DoorScanResult, string> = {
  admitted: "Let them in",
  already: "Already in",
  undone: "Taken back",
  void: "Not valid",
  unknown: "Not a ticket for this event",
};

const failureWords = (failure: unknown) =>
  failure instanceof ApiError
    ? failure.message
    : "No connection, so the sale wasn't recorded. Try again when it's back: sending it again won't sell it twice.";

export default function DoorPage() {
  const { id = "" } = useParams({ strict: false }) as { id?: string };
  const door = useDoor(id);
  // Refused by the server (a link shut, a session over): the copy on the
  // phone can't let anyone else in, as nothing it did would be sent.
  if (door.refused) return <Refused door={door} id={id} />;
  if (!door.state)
    return door.loading ? (
      <main
        id="main-content"
        className="grid min-h-dvh place-items-center p-6"
        aria-busy="true"
      >
        <Spinner />
      </main>
    ) : (
      <main id="main-content" className="grid min-h-dvh place-items-center p-6">
        <EmptyState
          icon={<WifiOff />}
          title="Couldn't reach the server"
          description="The door needs a connection the first time it opens on this phone. After that it keeps working offline."
          action={
            <Button onClick={() => void door.refreshAll()}>Try again</Button>
          }
        />
      </main>
    );
  return <DoorScreen door={door} state={door.state} id={id} />;
}

function Refused({ door, id }: { door: Door; id: string }) {
  const status = door.refused?.status;
  const staffLink = isDoorLink(id);
  const waiting = door.queue.length;
  const unsent = waiting
    ? ` ${waiting === 1 ? "1 scan" : `${waiting} scans`} on this phone ${waiting === 1 ? "hasn't" : "haven't"} reached the server${status === 401 ? ": they're sent once you sign in again." : status === 404 && staffLink ? " and can't with this link: tell the organiser who you let in." : "."}`
    : "";
  return (
    <main id="main-content" className="grid min-h-dvh place-items-center p-6">
      <EmptyState
        icon={<DoorOpen />}
        title={
          status === 401
            ? "Sign in to open the door"
            : status === 403
              ? "This door is for the event's organisers"
              : staffLink
                ? "This door link is closed"
                : "No such event"
        }
        description={`${
          status === 401
            ? "Admins sign in to open it. Door staff use the link the organiser sent them, no account needed."
            : status === 403
              ? "Ask the organiser for the door staff link."
              : (door.refused?.message ?? "")
        }${unsent}`}
        action={
          status === 401 ? (
            <Button asChild>
              <Link to="/sign-in" search={{ redirect: doorPath(id) } as never}>
                Sign in
              </Link>
            </Button>
          ) : undefined
        }
      />
    </main>
  );
}

function DoorScreen({
  door,
  state,
  id,
}: {
  door: Door;
  state: DoorState;
  id: string;
}) {
  const { tab = "scan" } = useSearch({ strict: false }) as { tab?: DoorTab };
  const navigate = useNavigate();
  const access = state.access;
  const writes = access !== "viewer";
  const [name, setName] = useState(() => staffName.get());
  const [askName, setAskName] = useState(() => access === "staff" && !name);
  const who = access === "admin" ? "You" : name || "Door staff";
  const [banner, setBanner] = useState<Banner | null>(null);
  const zone = state.event.timeZone;
  const clock = (at: string) => eventClock(at, zone);

  // The server's answer to the scan on screen, when it differs.
  const latest = door.notices[0];
  useEffect(() => {
    if (!latest) return;
    setBanner((current) =>
      current?.kind === "scan" && current.key === latest.key
        ? {
            ...current,
            result: latest.result,
            at: latest.checkedInAt,
            by: latest.checkedInBy,
          }
        : current,
    );
  }, [latest]);

  function admit(ticket: DoorTicket | null, note?: string) {
    const result = outcomeOf(ticket);
    const key = scanKey();
    if (ticket && result === "admitted")
      door.enqueue({
        key,
        ticketId: ticket.id,
        kind: "admit",
        at: new Date().toISOString(),
        name: who,
      });
    setBanner({
      kind: "scan",
      key,
      ticket,
      result,
      at: ticket?.checkedInAt ?? null,
      by: ticket?.checkedInBy ?? null,
      note: ticket ? undefined : note,
    });
  }
  function undo(ticket: DoorTicket) {
    // The check-in as the phone has it now (a banner's ticket is from
    // before it was let in): the undo takes back that one only.
    const of = door.tickets.find((each) => each.id === ticket.id)?.checkInKey;
    if (!of) return;
    const key = scanKey();
    door.enqueue({
      key,
      ticketId: ticket.id,
      kind: "undo",
      at: new Date().toISOString(),
      of,
      name: who,
    });
    setBanner({
      kind: "scan",
      key,
      ticket,
      result: "undone",
      at: null,
      by: null,
    });
  }
  async function scanned(text: string) {
    const token = tokenOfScan(text);
    if (!token) return admit(null, "That QR code isn't a ticket.");
    const hash = await hashToken(token);
    let ticket = door.tickets.find((each) => each.qr === hash) ?? null;
    // Bought a moment ago, or on another phone: read every ticket again.
    if (!ticket && !door.offline) {
      const fresh = await door.refreshAll();
      ticket =
        withQueue(fresh?.tickets ?? [], door.queue).find(
          (each) => each.qr === hash,
        ) ?? null;
    }
    admit(
      ticket,
      door.offline
        ? "Not on this phone's list. It may have been bought since the connection dropped: check it when it's back."
        : undefined,
    );
  }

  const setTab = (next: string) => {
    if (next)
      void navigate({
        to: ".",
        search: (previous: Record<string, unknown>) => ({
          ...previous,
          tab: next === "scan" ? undefined : next,
        }),
        replace: true,
      } as never);
  };

  if (askName)
    return (
      <NameForm
        title={state.event.title}
        initial={name}
        onDone={(given) => {
          staffName.set(given);
          setName(given.trim());
          setAskName(false);
        }}
      />
    );

  const percent = door.counts.total
    ? Math.round((door.counts.admitted / door.counts.total) * 100)
    : 0;
  return (
    <main
      id="main-content"
      className="mx-auto flex min-h-dvh w-full max-w-md flex-col gap-4 px-4 pt-4 pb-8"
    >
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] text-muted-foreground uppercase tracking-wide">
            The door
          </p>
          <h1 className="truncate font-semibold text-[17px] text-foreground leading-6">
            {state.event.title}
          </h1>
          <p className="text-[12px] text-muted-foreground">
            {eventShortDay(state.event.startsAt, zone)} ·{" "}
            {clock(state.event.startsAt)}–{clock(state.event.endsAt)}
            {state.event.status === "cancelled" && " · Cancelled"}
          </p>
        </div>
        <Connection door={door} />
      </header>

      <section aria-label="Who's in" className="flex flex-col gap-2">
        <p className="flex items-baseline gap-2 text-foreground">
          <span
            className="font-semibold text-[40px] tabular-nums leading-none"
            data-testid="door-admitted"
          >
            {door.counts.admitted}
          </span>
          <span className="text-[15px] text-muted-foreground">
            of {door.counts.total} in
          </span>
        </p>
        <Progress
          value={percent}
          label={`${percent}% of tickets in`}
          tone="success"
        />
      </section>

      {access === "viewer" && (
        <Alert tone="info">
          The demo shows the door read-only: names are hidden, and nobody can be
          let in or sold a ticket.
        </Alert>
      )}
      {door.sendError && <Alert tone="danger">{door.sendError}</Alert>}

      {banner && (
        <ResultBanner
          banner={banner}
          clock={clock}
          onUndo={writes ? undo : undefined}
          onClose={() => setBanner(null)}
        />
      )}

      <Notices door={door} clock={clock} />

      <Segmented
        type="single"
        value={tab}
        onValueChange={setTab}
        aria-label="What to do"
        className="h-10"
      >
        <SegmentedItem value="scan" className="h-9 text-[13px]">
          Scan
        </SegmentedItem>
        <SegmentedItem value="find" className="h-9 text-[13px]">
          Find
        </SegmentedItem>
        <SegmentedItem value="sell" className="h-9 text-[13px]">
          Sell
        </SegmentedItem>
      </Segmented>

      {tab === "scan" && (
        <div className="flex flex-col gap-4">
          <Scanner onCode={(text) => void scanned(text)} disabled={!writes} />
          <CodeForm
            disabled={!writes}
            onCode={(code) =>
              admit(findByCode(door.tickets, code), "No ticket has that code.")
            }
          />
        </div>
      )}
      {tab === "find" && (
        <FindList
          tickets={door.tickets}
          clock={clock}
          writes={writes}
          onAdmit={(ticket) => admit(ticket)}
          onUndo={undo}
        />
      )}
      {tab === "sell" && (
        <SaleForm
          door={door}
          id={id}
          who={access === "staff" ? name : undefined}
          writes={writes}
          onSold={(sale, tier, payment) =>
            setBanner({ kind: "sold", sale, tier, payment })
          }
        />
      )}

      <footer className="mt-auto flex flex-col gap-2 border-(--fr-card-border) border-t pt-3 text-[12px] text-muted-foreground">
        {access === "staff" && (
          <p>
            Letting people in as{" "}
            <span className="text-foreground">{name || "Door staff"}</span> ·{" "}
            <button
              type="button"
              className="text-tint underline-offset-4 hover:underline"
              onClick={() => setAskName(true)}
            >
              Change
            </button>
          </p>
        )}
        <div className="flex items-center justify-between gap-2">
          <span>
            {door.syncedAt
              ? `${door.offline ? "Last read at" : "Up to date at"} ${new Date(door.syncedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}`
              : "Not read yet"}
          </span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void door.refreshAll()}
          >
            <RefreshCw aria-hidden />
            Read every ticket again
          </Button>
        </div>
      </footer>
    </main>
  );
}

function Connection({ door }: { door: Door }) {
  const waiting = door.queue.length;
  if (door.offline)
    return (
      <Badge variant="warning" className="h-6 gap-1 text-[11px]">
        <WifiOff className="size-3" aria-hidden />
        Offline{waiting ? ` · ${waiting} to send` : ""}
      </Badge>
    );
  if (waiting)
    return (
      <Badge variant="neutral" className="h-6 text-[11px]">
        Sending {waiting}…
      </Badge>
    );
  return (
    <Badge variant="success" className="h-6 text-[11px]">
      Live
    </Badge>
  );
}

function ResultBanner({
  banner,
  clock,
  onUndo,
  onClose,
}: {
  banner: Banner;
  clock: (at: string) => string;
  onUndo?: (ticket: DoorTicket) => void;
  onClose: () => void;
}) {
  if (banner.kind === "sold") {
    const { sale } = banner;
    const admitted = sale.tickets.some((ticket) => ticket.checkedInAt);
    return (
      <output
        className="flex items-start gap-3 rounded-xl bg-success-dimmed p-4 text-success"
        data-result="sold"
      >
        <CircleCheck className="mt-0.5 size-6 shrink-0" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-[17px]">
            Sold {sale.tickets.length} × {banner.tier}
          </p>
          <p className="text-[13px] text-foreground">
            {sale.total
              ? `${formatPrice(sale.total, sale.currency)} ${banner.payment === "cash" ? "in cash" : "by card"}`
              : "Free"}{" "}
            · order #{sale.number} · {admitted ? "let in" : "not let in yet"}
          </p>
        </div>
        <Button variant="ghost" size="sm" onClick={onClose}>
          Done
        </Button>
      </output>
    );
  }
  const { ticket, result } = banner;
  const tone =
    result === "admitted"
      ? "bg-success-dimmed text-success"
      : result === "already"
        ? "bg-(--fr-warning)/12 text-(--fr-warning)"
        : result === "undone"
          ? "bg-button text-foreground"
          : "bg-(--fr-destructive-dimmed) text-destructive";
  const Icon =
    result === "admitted"
      ? CircleCheck
      : result === "already"
        ? CircleAlert
        : result === "undone"
          ? Undo2
          : CircleX;
  return (
    <output
      className={`flex items-start gap-3 rounded-xl p-4 ${tone}`}
      data-result={result}
    >
      <Icon className="mt-0.5 size-6 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-[17px]">{resultWords[result]}</p>
        {ticket && (
          <p className="text-[15px] text-foreground">
            {ticket.name} · {ticket.tier}
          </p>
        )}
        <p className="text-[13px] text-foreground/80">
          {result === "already" && banner.at
            ? `In at ${clock(banner.at)}${banner.by ? ` by ${banner.by}` : ""}.`
            : result === "void"
              ? "This ticket was refunded or cancelled."
              : result === "unknown"
                ? (banner.note ??
                  "It may be for another event, or not paid for.")
                : null}
        </p>
      </div>
      <div className="flex flex-col items-end gap-1">
        {ticket && result === "admitted" && onUndo && (
          <Button variant="ghost" size="sm" onClick={() => onUndo(ticket)}>
            <Undo2 aria-hidden />
            Undo
          </Button>
        )}
        <Button variant="ghost" size="sm" onClick={onClose}>
          Done
        </Button>
      </div>
    </output>
  );
}

function Notices({
  door,
  clock,
}: {
  door: Door;
  clock: (at: string) => string;
}) {
  if (!door.notices.length) return null;
  return (
    <section aria-label="Needs a look" className="flex flex-col gap-2">
      {door.notices.slice(0, 3).map((notice) => (
        <Alert
          key={notice.key}
          tone="warning"
          onDismiss={() => door.dismissNotice(notice.key)}
        >
          {notice.ticket?.name ?? "A ticket"}:{" "}
          {notice.kind === "undo"
            ? `let in again${notice.checkedInAt ? ` at ${clock(notice.checkedInAt)}` : ""}${notice.checkedInBy ? ` by ${notice.checkedInBy}` : ""} before this phone's undo reached the server, so they're still in.`
            : notice.result === "already"
              ? `already let in${notice.checkedInAt ? ` at ${clock(notice.checkedInAt)}` : ""}${notice.checkedInBy ? ` by ${notice.checkedInBy}` : ""}, before this phone's scan reached the server.`
              : notice.result === "void"
                ? "refunded or cancelled, though this phone let them in."
                : "not a ticket for this event, though this phone let them in."}
        </Alert>
      ))}
    </section>
  );
}

function CodeForm({
  disabled,
  onCode,
}: {
  disabled: boolean;
  onCode: (code: string) => void;
}) {
  const inputId = useId();
  const [code, setCode] = useState("");
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!code.trim()) return;
    onCode(code);
    setCode("");
  };
  return (
    <form onSubmit={submit} className="flex items-end gap-2">
      <Field label="Or type the door code" htmlFor={inputId} className="flex-1">
        <Input
          id={inputId}
          value={code}
          onChange={(event) => setCode(event.target.value)}
          placeholder="ABCD-1234"
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          className="h-10 font-mono text-[15px] uppercase"
          disabled={disabled}
        />
      </Field>
      <Button type="submit" size="lg" variant="outline" disabled={disabled}>
        Check
      </Button>
    </form>
  );
}

const shown = 30;

function FindList({
  tickets,
  clock,
  writes,
  onAdmit,
  onUndo,
}: {
  tickets: DoorTicket[];
  clock: (at: string) => string;
  writes: boolean;
  onAdmit: (ticket: DoorTicket) => void;
  onUndo: (ticket: DoorTicket) => void;
}) {
  const inputId = useId();
  const [query, setQuery] = useState("");
  const found = query.trim()
    ? searchTickets(tickets, query)
    : tickets
        .filter((ticket) => ticket.checkedInAt && ticket.status === "valid")
        .sort((a, b) =>
          (b.checkedInAt ?? "").localeCompare(a.checkedInAt ?? ""),
        )
        .slice(0, 5);
  return (
    <div className="flex flex-col gap-3">
      <Field label="Find by name or door code" htmlFor={inputId}>
        <div className="relative">
          <Search
            className="-translate-y-1/2 absolute top-1/2 left-3 size-4 text-muted-foreground"
            aria-hidden
          />
          <Input
            id={inputId}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Ann Archer"
            autoComplete="off"
            spellCheck={false}
            className="h-10 pl-9 text-[15px]"
          />
        </div>
      </Field>
      {!query.trim() && (
        <p className="text-[12px] text-muted-foreground">
          {found.length ? "Let in most recently" : "Type a name to find them."}
        </p>
      )}
      {query.trim() && !found.length && (
        <p className="text-[13px] text-muted-foreground">
          Nobody by that name. A ticket bought at the door or a moment ago shows
          once it's read; try "Read every ticket again".
        </p>
      )}
      <ul className="flex flex-col divide-y divide-(--fr-card-border) rounded-xl border border-(--fr-card-border) bg-panel">
        {found.slice(0, shown).map((ticket) => (
          <li
            key={ticket.id}
            className="flex items-center justify-between gap-3 px-3 py-2.5"
          >
            <div className="min-w-0">
              <p className="truncate font-medium text-[15px] text-foreground">
                {ticket.name}
              </p>
              <p className="truncate text-[12px] text-muted-foreground">
                {ticket.tier} · <span className="font-mono">{ticket.code}</span>
                {ticket.checkedInAt &&
                  ` · in at ${clock(ticket.checkedInAt)}${ticket.checkedInBy ? ` by ${ticket.checkedInBy}` : ""}`}
              </p>
            </div>
            {ticket.status === "void" ? (
              <Badge variant="destructive">Not valid</Badge>
            ) : ticket.checkedInAt ? (
              <Button
                variant="ghost"
                onClick={() => onUndo(ticket)}
                disabled={!writes || !ticket.checkInKey}
                aria-label={`Take back ${ticket.name}'s check-in`}
              >
                <Undo2 aria-hidden />
                Undo
              </Button>
            ) : (
              <Button
                size="lg"
                onClick={() => onAdmit(ticket)}
                disabled={!writes}
              >
                Let in
              </Button>
            )}
          </li>
        ))}
      </ul>
      {found.length > shown && (
        <p className="text-[12px] text-muted-foreground">
          {found.length - shown} more: type more of the name.
        </p>
      )}
    </div>
  );
}

function SaleForm({
  door,
  id,
  who,
  writes,
  onSold,
}: {
  door: Door;
  id: string;
  who: string | undefined;
  writes: boolean;
  onSold: (sale: DoorSale, tier: string, payment: DoorPayment) => void;
}) {
  const state = door.state;
  const client = useQueryClient();
  const ids = { name: useId(), email: useId(), amount: useId() };
  const tiers = state?.tiers ?? [];
  const [tierId, setTierId] = useState(tiers[0]?.id ?? "");
  const tier = tiers.find((each) => each.id === tierId) ?? tiers[0];
  const [quantity, setQuantity] = useState(1);
  const [amount, setAmount] = useState<number | null>(tier?.price ?? null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [payment, setPayment] = useState<DoorPayment>("cash");
  const [admitNow, setAdmitNow] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // The order's id, kept until it's sold: sent again, it's the same sale.
  const [saleId, setSaleId] = useState(() => crypto.randomUUID());
  const currency = state?.currency ?? "GBP";
  const most = Math.max(
    1,
    Math.min(ticketLimits.perOrder, tier?.left ?? ticketLimits.perOrder),
  );
  const each = tier?.payWhatYouWant ? (amount ?? 0) : (tier?.price ?? 0);
  const total = each * quantity;
  const sell = useMutation({
    mutationFn: () => {
      if (!tier) throw new Error("Choose a ticket");
      return sellAtDoor(id, {
        id: saleId,
        tierId: tier.id,
        quantity,
        amount: tier.payWhatYouWant ? (amount ?? 0) : undefined,
        name,
        email: email.trim(),
        payment,
        admit: admitNow,
        by: who || undefined,
      });
    },
    onSuccess: (sale) => {
      client.setQueryData(doorKey(id), (current: typeof state) =>
        current ? addTickets(current, sale.tickets, sale.counts) : current,
      );
      void door.refreshAll();
      onSold(sale, tier?.name ?? "", payment);
      setSaleId(crypto.randomUUID());
      setQuantity(1);
      setName("");
      setEmail("");
      setError(null);
    },
    onError: (failure) => setError(failureWords(failure)),
  });

  if (!state) return null;
  if (!state.sells || !tier)
    return (
      <Alert tone="info">
        {state.event.status === "cancelled"
          ? "The event is cancelled, so nothing's sold at the door."
          : state.event.status === "ended"
            ? "The event is over, so nothing's sold at the door."
            : "This event doesn't sell tickets, so there's nothing to sell at the door."}
      </Alert>
    );

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return setError("Enter the name for the tickets");
    if (tier.payWhatYouWant && (amount ?? 0) < tier.price)
      return setError(
        `Pay what you want starts at ${formatPrice(tier.price, currency)}`,
      );
    setError(null);
    sell.mutate();
  };
  const soldOut = tier.left !== null && tier.left < 1;
  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-[12px] text-foreground">Ticket</legend>
        {tiers.map((option) => (
          <label
            key={option.id}
            className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-(--fr-card-border) bg-panel px-3 py-2.5 has-checked:border-tint has-checked:bg-tint-dimmed"
          >
            <span className="flex items-center gap-3">
              <input
                type="radio"
                name="door-tier"
                value={option.id}
                checked={option.id === tier.id}
                onChange={() => {
                  setTierId(option.id);
                  setAmount(option.price);
                  setQuantity(1);
                }}
                className="size-4 accent-(--color-tint)"
              />
              <span className="text-[15px] text-foreground">{option.name}</span>
            </span>
            <span className="text-right text-[12px] text-muted-foreground">
              {option.price
                ? `${formatPrice(option.price, currency)}${option.payWhatYouWant ? " or more" : ""}`
                : option.payWhatYouWant
                  ? "Pay what you want"
                  : "Free"}
              <br />
              {option.left === null
                ? "No limit"
                : option.left < 1
                  ? "Sold out"
                  : `${option.left} left`}
            </span>
          </label>
        ))}
      </fieldset>

      <div className="flex items-end gap-3">
        <fieldset className="flex flex-col gap-1.5">
          <legend className="mb-1.5 text-[12px] text-foreground">
            How many
          </legend>
          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="outline"
              size="icon-lg"
              aria-label="One fewer"
              disabled={quantity <= 1}
              onClick={() => setQuantity((n) => Math.max(1, n - 1))}
            >
              <Minus aria-hidden />
            </Button>
            <output
              className="w-10 text-center font-semibold text-[17px] tabular-nums"
              aria-live="polite"
            >
              {quantity}
            </output>
            <Button
              type="button"
              variant="outline"
              size="icon-lg"
              aria-label="One more"
              disabled={quantity >= most}
              onClick={() => setQuantity((n) => Math.min(most, n + 1))}
            >
              <Plus aria-hidden />
            </Button>
          </div>
        </fieldset>
        {tier.payWhatYouWant && (
          <Field label="Each pays" htmlFor={ids.amount} className="flex-1">
            <MoneyInput
              id={ids.amount}
              value={amount}
              currency={currency}
              onChange={setAmount}
              className="h-10 text-[15px]"
            />
          </Field>
        )}
      </div>

      <Field label="Name on the tickets" htmlFor={ids.name}>
        <Input
          id={ids.name}
          value={name}
          onChange={(event) => setName(event.target.value)}
          autoComplete="off"
          maxLength={ticketLimits.attendeeName}
          className="h-10 text-[15px]"
        />
      </Field>
      <Field
        label="Email"
        htmlFor={ids.email}
        optional
        hint="Their tickets are emailed here."
      >
        <Input
          id={ids.email}
          type="email"
          inputMode="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          autoComplete="off"
          maxLength={ticketLimits.email}
          className="h-10 text-[15px]"
        />
      </Field>

      {total > 0 && (
        <div className="flex flex-col gap-1.5">
          <span className="text-[12px] text-foreground">Paid</span>
          <Segmented
            type="single"
            value={payment}
            onValueChange={(next) => next && setPayment(next as DoorPayment)}
            aria-label="Paid"
            className="h-10"
          >
            {(["cash", "card"] as const).map((option) => (
              <SegmentedItem
                key={option}
                value={option}
                className="h-9 text-[13px]"
              >
                {doorPaymentLabels[option]}
              </SegmentedItem>
            ))}
          </Segmented>
          {payment === "card" && (
            <p className="text-[12px] text-muted-foreground">
              On the venue's card reader: this records the sale, it doesn't take
              the payment.
            </p>
          )}
        </div>
      )}

      <CheckboxField
        label="Let them in now"
        checked={admitNow}
        onCheckedChange={(checked) => setAdmitNow(checked === true)}
      />

      {error && <Alert tone="danger">{error}</Alert>}
      {door.offline && (
        <Alert tone="warning">
          A sale needs a connection, so the places are really there. Scans still
          work offline.
        </Alert>
      )}
      <Button
        type="submit"
        size="lg"
        block
        disabled={!writes || door.offline || sell.isPending || soldOut}
      >
        {sell.isPending
          ? "Recording…"
          : soldOut
            ? "Sold out"
            : total > 0
              ? `Record ${formatPrice(total, currency)} ${payment === "cash" ? "cash" : "card"} sale`
              : `Record ${quantity === 1 ? "a free ticket" : `${quantity} free tickets`}`}
      </Button>
      <p className="text-[12px] text-muted-foreground">
        Kept as a paid order in the store, marked paid at the door. Refund it by
        hand: Stripe never saw it.
      </p>
    </form>
  );
}

function NameForm({
  title,
  initial,
  onDone,
}: {
  title: string;
  initial: string;
  onDone: (name: string) => void;
}) {
  const inputId = useId();
  const [name, setName] = useState(initial);
  return (
    <main
      id="main-content"
      className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-4 p-6"
    >
      <DoorOpen className="size-8 text-tint" aria-hidden />
      <div>
        <p className="text-[12px] text-muted-foreground">{title}</p>
        <h1 className="font-semibold text-[20px] text-foreground">
          Who's on the door?
        </h1>
        <p className="text-[13px] text-muted-foreground">
          Your name goes on each person you let in, so the organiser can see who
          did.
        </p>
      </div>
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          onDone(name);
        }}
      >
        <Field label="Your name" htmlFor={inputId}>
          <Input
            id={inputId}
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={doorLimits.staffName}
            autoComplete="name"
            className="h-10 text-[15px]"
          />
        </Field>
        <Button type="submit" size="lg" block>
          Open the door
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="lg"
          block
          onClick={() => onDone("")}
        >
          Skip
        </Button>
      </form>
    </main>
  );
}
