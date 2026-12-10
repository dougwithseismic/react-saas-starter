import type { DoorState, DoorTicket } from "@repo/contracts";
import { beforeEach, describe, expect, it } from "vitest";
import {
  addTickets,
  applyResults,
  countsOf,
  findByCode,
  hashToken,
  keepFor,
  loadSnapshot,
  mergeState,
  outcomeOf,
  pruneSnapshots,
  saveSnapshot,
  searchTickets,
  tokenOfScan,
  withQueue,
} from "../src/features/events/door/store";

/*
 * The door page's own copy (PRD 147, part C1): reads laid over each other,
 * scans kept offline on top, the server's answers replacing the guesses,
 * a ticket's QR code and door code found, and the copy dropped after a
 * week.
 */

const ticket = (
  id: string,
  name: string,
  extra: Partial<DoorTicket> = {},
): DoorTicket => ({
  id,
  name,
  tier: "Standard",
  code: `${id.toUpperCase()}-0000`,
  qr: `hash-${id}`,
  status: "valid",
  checkedInAt: null,
  checkedInBy: null,
  checkInKey: null,
  ...extra,
});

const state = (tickets: DoorTicket[], extra: Partial<DoorState> = {}) =>
  ({
    event: {
      id: "event-1",
      title: "Night",
      startsAt: "2026-12-10T19:00:00.000Z",
      endsAt: "2026-12-10T22:00:00.000Z",
      timeZone: "Europe/London",
      status: "live",
    },
    access: "admin",
    sells: true,
    currency: "GBP",
    tiers: [],
    counts: countsOf(tickets),
    tickets,
    full: true,
    at: "2026-12-10T19:00:00.000Z",
    ...extra,
  }) as DoorState;

describe("the door's copy", () => {
  beforeEach(() => localStorage.clear());

  it("lays a read of what changed over the last read", () => {
    const first = state([
      ticket("ann", "Ann Archer"),
      ticket("bo", "Bo Baker"),
    ]);
    const next = mergeState(
      first,
      state(
        [ticket("bo", "Bo Baker", { status: "void" }), ticket("al", "Al Able")],
        { full: false, at: "2026-12-10T19:05:00.000Z" },
      ),
    );
    expect(next.tickets.map((each) => [each.name, each.status])).toEqual([
      ["Al Able", "valid"],
      ["Ann Archer", "valid"],
      ["Bo Baker", "void"],
    ]);
    expect(next.at).toBe("2026-12-10T19:05:00.000Z");
    expect(countsOf(next.tickets)).toEqual({ admitted: 0, total: 2 });
    // A full read replaces it all.
    expect(
      mergeState(next, state([ticket("ann", "Ann Archer")])).tickets,
    ).toHaveLength(1);
  });

  it("shows scans kept offline on top, and the server's answers after", () => {
    const read = state([ticket("ann", "Ann Archer"), ticket("bo", "Bo Baker")]);
    const queue = [
      {
        key: "k1",
        ticketId: "ann",
        kind: "admit" as const,
        at: "2026-12-10T19:01:00.000Z",
        name: "Sam",
      },
      {
        key: "k2",
        ticketId: "bo",
        kind: "admit" as const,
        at: "2026-12-10T19:02:00.000Z",
        name: "Sam",
      },
      {
        key: "k3",
        ticketId: "bo",
        kind: "undo" as const,
        at: "2026-12-10T19:03:00.000Z",
        of: "k2",
        name: "Sam",
      },
      {
        key: "k4",
        ticketId: "ann",
        kind: "admit" as const,
        at: "2026-12-10T19:04:00.000Z",
        name: "Sam",
      },
    ];
    const seen = withQueue(read.tickets, queue);
    expect(seen.find((each) => each.id === "ann")).toMatchObject({
      checkedInAt: "2026-12-10T19:01:00.000Z",
      checkedInBy: "Sam",
    });
    expect(seen.find((each) => each.id === "ann")?.checkInKey).toBe("k1");
    expect(seen.find((each) => each.id === "bo")?.checkedInAt).toBeNull();
    expect(countsOf(seen)).toEqual({ admitted: 1, total: 2 });
    // An undo takes back only the check-in it names, never a later one.
    const later = withQueue(
      [ticket("bo", "Bo Baker", { checkedInAt: "x", checkInKey: "kim-1" })],
      [{ ...(queue[2] as (typeof queue)[number]) }],
    );
    expect(later[0]?.checkedInAt).toBe("x");
    expect(outcomeOf(seen[0] ?? null)).toBe("already");
    expect(outcomeOf(seen[1] ?? null)).toBe("admitted");
    expect(outcomeOf(null)).toBe("unknown");

    // Another phone let Ann in first: the server says so.
    const answered = applyResults(read, {
      results: [
        {
          key: "k1",
          ticketId: "ann",
          result: "already",
          checkedInAt: "2026-12-10T18:59:00.000Z",
          checkedInBy: "Kim",
          checkInKey: "kim-1",
        },
        {
          key: "k2",
          ticketId: "bo",
          result: "void",
          checkedInAt: null,
          checkedInBy: null,
          checkInKey: null,
        },
      ],
      counts: { admitted: 1, total: 1 },
    });
    expect(answered.tickets.find((each) => each.id === "ann")).toMatchObject({
      checkedInAt: "2026-12-10T18:59:00.000Z",
      checkedInBy: "Kim",
      checkInKey: "kim-1",
    });
    expect(answered.tickets.find((each) => each.id === "bo")?.status).toBe(
      "void",
    );
    expect(
      outcomeOf(answered.tickets.find((each) => each.id === "bo") ?? null),
    ).toBe("void");
    expect(answered.counts).toEqual({ admitted: 1, total: 1 });
  });

  it("adds a door sale's tickets", () => {
    const read = state([ticket("ann", "Ann Archer")]);
    const sold = addTickets(
      read,
      [ticket("cy", "Cy Cooper", { checkedInAt: "2026-12-10T19:10:00.000Z" })],
      { admitted: 1, total: 2 },
    );
    expect(sold.tickets.map((each) => each.name)).toEqual([
      "Ann Archer",
      "Cy Cooper",
    ]);
    expect(sold.counts).toEqual({ admitted: 1, total: 2 });
  });

  it("reads a ticket's token from its QR code", () => {
    expect(tokenOfScan("https://example.com/tickets/abc.SIG")).toBe("abc.SIG");
    expect(tokenOfScan("https://example.com/tickets/abc.2.SIG%2Dx/")).toBe(
      "abc.2.SIG-x",
    );
    expect(tokenOfScan("abc.2.SIG_x-y")).toBe("abc.2.SIG_x-y");
    expect(tokenOfScan("https://example.com/events/night")).toBeNull();
    expect(tokenOfScan("hello there")).toBeNull();
    expect(tokenOfScan("")).toBeNull();
  });

  it("hashes a token as the server does", async () => {
    expect(await hashToken("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });

  it("finds a ticket by its door code or its holder's name", () => {
    const tickets = [
      ticket("ann", "Ann Archer", { code: "ABCD-2345" }),
      ticket("zoe", "Zoë Ångström", { code: "WXYZ-6789" }),
    ];
    expect(findByCode(tickets, "abcd 2345")?.id).toBe("ann");
    expect(findByCode(tickets, "abcd-234")).toBeNull();
    expect(findByCode(tickets, "ab")).toBeNull();
    expect(searchTickets(tickets, "zoe ang").map((each) => each.id)).toEqual([
      "zoe",
    ]);
    expect(searchTickets(tickets, "archer ann").map((each) => each.id)).toEqual(
      ["ann"],
    );
    expect(searchTickets(tickets, "wxyz").map((each) => each.id)).toEqual([
      "zoe",
    ]);
    expect(searchTickets(tickets, "  ")).toEqual([]);
  });

  it("keeps the copy on the phone for a week", () => {
    const now = Date.parse("2026-12-10T19:00:00.000Z");
    const read = state([ticket("ann", "Ann Archer")]);
    saveSnapshot("event-1", { state: read, queue: [], savedAt: now });
    saveSnapshot("event-old", {
      state: read,
      queue: [],
      savedAt: now - keepFor,
    });
    localStorage.setItem("door:broken", "{not json");
    expect(loadSnapshot("event-1", now)?.state.tickets).toHaveLength(1);
    pruneSnapshots(now);
    expect(localStorage.getItem("door:event-1")).not.toBeNull();
    expect(localStorage.getItem("door:event-old")).toBeNull();
    expect(localStorage.getItem("door:broken")).toBeNull();
  });
});
