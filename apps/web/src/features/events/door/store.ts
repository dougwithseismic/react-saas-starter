/*
 * The door page's own copy of an event's tickets (PRD 147, part C1), kept
 * on the phone so it goes on letting people in while the connection drops.
 * The last read and the scans not yet sent are saved per door address; a
 * scan is applied here at once and sent with its own key when the server
 * can be reached, and the server's answer (admitted once, whatever order
 * phones send in) replaces the guess. Nothing here talks to the server.
 */
import {
  type DoorCounts,
  type DoorScan,
  type DoorScanResult,
  type DoorScans,
  type DoorState,
  type DoorTicket,
  doorStateSchema,
} from "@repo/contracts";
import { z } from "zod";

/** A scan kept until the server has it, with who did it here. */
export type QueuedScan = DoorScan & { name: string };

export type DoorSnapshot = {
  state: DoorState;
  queue: QueuedScan[];
  savedAt: number;
};

const snapshotSchema = z.object({
  state: doorStateSchema,
  queue: z.array(
    z.object({
      key: z.string(),
      ticketId: z.string(),
      kind: z.enum(["admit", "undo"]),
      at: z.string(),
      of: z.string().optional(),
      name: z.string(),
    }),
  ),
  savedAt: z.number(),
});

const prefix = "door:";
const nameKey = "door-name";
/** A door's copy is dropped a week after it was last saved. */
export const keepFor = 7 * 24 * 60 * 60_000;

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** The copy saved for this door address, if it's there and recent. */
export function loadSnapshot(id: string, now = Date.now()) {
  const store = storage();
  const raw = store?.getItem(prefix + id);
  if (!raw) return null;
  try {
    const parsed = snapshotSchema.safeParse(JSON.parse(raw));
    if (parsed.success && now - parsed.data.savedAt < keepFor)
      return parsed.data as DoorSnapshot;
  } catch {}
  store?.removeItem(prefix + id);
  return null;
}

export function saveSnapshot(id: string, snapshot: DoorSnapshot) {
  try {
    storage()?.setItem(prefix + id, JSON.stringify(snapshot));
  } catch {
    // Full or refused: the page still works, just not after a reload.
  }
}

/** Drops every door's copy older than a week, and those with nothing left. */
export function pruneSnapshots(now = Date.now()) {
  const store = storage();
  if (!store) return;
  for (let index = store.length - 1; index >= 0; index--) {
    const key = store.key(index);
    if (key?.startsWith(prefix)) loadSnapshot(key.slice(prefix.length), now);
  }
}

/** The name door staff gave, kept for the next shift on this phone. */
export const staffName = {
  get: () => storage()?.getItem(nameKey) ?? "",
  set: (name: string) => {
    try {
      storage()?.setItem(nameKey, name.trim());
    } catch {}
  },
};

/** The next read laid over the last: all of it, or only what changed. */
export function mergeState(previous: DoorState | null, next: DoorState) {
  if (next.full || !previous) return next;
  const changed = new Map(next.tickets.map((ticket) => [ticket.id, ticket]));
  const tickets = previous.tickets.map(
    (ticket) => changed.get(ticket.id) ?? ticket,
  );
  const known = new Set(previous.tickets.map((ticket) => ticket.id));
  for (const ticket of next.tickets)
    if (!known.has(ticket.id)) tickets.push(ticket);
  return { ...next, tickets: sortTickets(tickets), full: true };
}

const sortTickets = (tickets: DoorTicket[]) =>
  [...tickets].sort(
    (a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
  );

/** The server's answer to scans, applied to the copy. */
export function applyResults(state: DoorState, answer: DoorScans): DoorState {
  const results = new Map(answer.results.map((each) => [each.ticketId, each]));
  return {
    ...state,
    counts: answer.counts,
    tickets: state.tickets.map((ticket) => {
      const result = results.get(ticket.id);
      if (!result) return ticket;
      if (result.result === "void") return { ...ticket, status: "void" };
      if (result.result === "unknown") return ticket;
      return {
        ...ticket,
        checkedInAt: result.checkedInAt,
        checkedInBy: result.checkedInBy,
        checkInKey: result.checkInKey,
      };
    }),
  };
}

/** Tickets as the door sees them now: the last read, with the queue on top. */
export function withQueue(tickets: DoorTicket[], queue: QueuedScan[]) {
  if (!queue.length) return tickets;
  const byId = new Map(tickets.map((ticket) => [ticket.id, ticket]));
  for (const scan of queue) {
    const ticket = byId.get(scan.ticketId);
    if (ticket?.status !== "valid") continue;
    // An undo takes back only the check-in it names, as the server does.
    if (scan.kind === "undo") {
      if (ticket.checkInKey === scan.of)
        byId.set(ticket.id, {
          ...ticket,
          checkedInAt: null,
          checkedInBy: null,
          checkInKey: null,
        });
    } else if (!ticket.checkedInAt)
      byId.set(ticket.id, {
        ...ticket,
        checkedInAt: scan.at,
        checkedInBy: scan.name || null,
        checkInKey: scan.key,
      });
  }
  return tickets.map((ticket) => byId.get(ticket.id) ?? ticket);
}

/** Valid tickets and how many are in, counted on the phone. */
export function countsOf(tickets: DoorTicket[]): DoorCounts {
  const valid = tickets.filter((ticket) => ticket.status === "valid");
  return {
    admitted: valid.filter((ticket) => ticket.checkedInAt).length,
    total: valid.length,
  };
}

/**
 * The token in what a camera read: a ticket's page (its QR code holds the
 * full address) or the token alone. Anything else isn't a ticket.
 */
export function tokenOfScan(text: string) {
  const value = text.trim();
  if (!value) return null;
  let path = value;
  try {
    path = new URL(value).pathname;
  } catch {}
  const match = /(?:^|\/)tickets\/([^/?#]+)\/?$/.exec(path);
  const raw =
    match?.[1] ?? (/^[\w-]+(\.[\w-]+){1,2}$/.test(value) ? value : "");
  if (!raw) return null;
  try {
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
}

/** SHA-256 of a ticket's token in hex: what the door state's `qr` holds. */
export async function hashToken(token: string) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(token),
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

/** A door code as typed: letters and digits only, in capitals. */
const plainCode = (code: string) =>
  code.replace(/[^a-z0-9]/gi, "").toUpperCase();

export function findByCode(tickets: DoorTicket[], typed: string) {
  const code = plainCode(typed);
  if (code.length < 4) return null;
  return tickets.find((ticket) => plainCode(ticket.code) === code) ?? null;
}

const folded = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

/** Tickets whose holder's name has every word typed, or whose code matches. */
export function searchTickets(tickets: DoorTicket[], query: string) {
  const words = folded(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const code = plainCode(query);
  return tickets.filter((ticket) => {
    const name = folded(ticket.name);
    return (
      words.every((word) => name.includes(word)) ||
      (code.length >= 4 && plainCode(ticket.code).startsWith(code))
    );
  });
}

/** What the door says about a ticket, before the server has heard. */
export function outcomeOf(ticket: DoorTicket | null): DoorScanResult {
  if (!ticket) return "unknown";
  if (ticket.status === "void") return "void";
  return ticket.checkedInAt ? "already" : "admitted";
}

/** A scan's key, made here so sending it twice is the same scan. */
export const scanKey = () => crypto.randomUUID();

/** A sale's tickets added to the copy, with the server's counts. */
export const addTickets = (
  state: DoorState,
  added: DoorTicket[],
  counts: DoorCounts,
) => mergeState(state, { ...state, counts, full: false, tickets: added });
