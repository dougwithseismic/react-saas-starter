/*
 * The door page's link to the server (PRD 147, part C1). TanStack Query
 * holds the door's tickets: the first read takes all of them, then every
 * few seconds only what changed since (other phones' scans, new sales), and
 * all of them again every couple of minutes or when the connection comes
 * back. Scans wait in a queue saved on the phone and go in order, in
 * batches, as soon as the server can be reached; its answer to each
 * replaces what the phone guessed, and any that differ (someone let in by
 * another phone first) are kept as notices for the staff to see.
 */
import {
  type DoorAccess,
  type DoorScanResult,
  type DoorState,
  type DoorTicket,
  doorLimits,
} from "@repo/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError } from "../../../lib/auth-client";
import { readDoor, sendScans } from "../queries";
import {
  applyResults,
  countsOf,
  type DoorSnapshot,
  loadSnapshot,
  mergeState,
  pruneSnapshots,
  type QueuedScan,
  saveSnapshot,
  withQueue,
} from "./store";

const pollMs = 5_000;
const fullEveryMs = 2 * 60_000;

/** Something the server said that the phone hadn't guessed. */
export type DoorNotice = {
  key: string;
  /** An admit someone beat this phone to, or an undo of a check-in that's gone. */
  kind: "admit" | "undo";
  ticket: DoorTicket | null;
  result: DoorScanResult;
  checkedInAt: string | null;
  checkedInBy: string | null;
};

export const doorKey = (id: string) => ["door", id] as const;

/** A refusal that means this page can't open the door at all. */
export const shutOut = (error: unknown) =>
  error instanceof ApiError && [401, 403, 404].includes(error.status)
    ? error
    : null;

export function useDoor(id: string) {
  const client = useQueryClient();
  const key = doorKey(id);
  const [saved] = useState<DoorSnapshot | null>(() => {
    pruneSnapshots();
    return loadSnapshot(id);
  });
  const [queue, setQueue] = useState<QueuedScan[]>(saved?.queue ?? []);
  const queueRef = useRef(queue);
  const lastFull = useRef(0);
  const sending = useRef(false);
  const [notices, setNotices] = useState<DoorNotice[]>([]);
  const [sendError, setSendError] = useState<string | null>(null);

  const query = useQuery({
    queryKey: key,
    queryFn: async ({ signal }) => {
      const previous = client.getQueryData<DoorState>(key) ?? null;
      const full = !previous || Date.now() - lastFull.current >= fullEveryMs;
      const next = await readDoor(id, full ? undefined : previous?.at, signal);
      if (next.full) lastFull.current = Date.now();
      return mergeState(full ? null : previous, next);
    },
    // The copy saved on this phone, shown at once and read again.
    initialData: saved?.state,
    initialDataUpdatedAt: 0,
    refetchInterval: pollMs,
    refetchOnWindowFocus: true,
    networkMode: "always",
    retry: false,
  });
  const state = query.data ?? null;

  const keepQueue = useCallback((next: QueuedScan[]) => {
    queueRef.current = next;
    setQueue(next);
  }, []);

  // Saved on every change, so a reload (or a flat battery) loses nothing.
  useEffect(() => {
    if (state) saveSnapshot(id, { state, queue, savedAt: Date.now() });
  }, [id, state, queue]);

  /** Sends what's queued, in order, until it's all sent or it fails. */
  const flush = useCallback(async () => {
    if (sending.current) return;
    sending.current = true;
    try {
      while (queueRef.current.length) {
        const first = queueRef.current[0] as QueuedScan;
        // One name per batch: the name door staff gave for these scans.
        const other = queueRef.current.findIndex((s) => s.name !== first.name);
        const batch = queueRef.current.slice(
          0,
          Math.min(doorLimits.scans, other === -1 ? doorLimits.scans : other),
        );
        let answer: Awaited<ReturnType<typeof sendScans>>;
        try {
          answer = await sendScans(id, {
            scans: batch.map(({ name: _name, ...scan }) => scan),
            by: first.name || undefined,
          });
        } catch (failure) {
          // A batch the server won't take never will: drop it, and say so.
          if (failure instanceof ApiError && failure.status === 400) {
            const dropped = new Set(batch.map((scan) => scan.key));
            keepQueue(queueRef.current.filter((s) => !dropped.has(s.key)));
            setSendError(
              `${batch.length === 1 ? "A scan" : `${batch.length} scans`} couldn't be sent: ${failure.message}`,
            );
            continue;
          }
          throw failure;
        }
        const sent = new Set(batch.map((scan) => scan.key));
        keepQueue(queueRef.current.filter((scan) => !sent.has(scan.key)));
        setSendError(null);
        // A read already on its way may predate these scans: it's dropped,
        // so it can't overwrite their answers (the next one comes in 5s).
        await client.cancelQueries({ queryKey: key, exact: true });
        const before = client.getQueryData<DoorState>(key);
        client.setQueryData<DoorState>(key, (current) =>
          current ? applyResults(current, answer) : current,
        );
        const surprises: DoorNotice[] = answer.results.flatMap((each) => {
          const scan = batch.find((one) => one.key === each.key);
          const differs =
            scan?.kind === "admit"
              ? each.result !== "admitted"
              : each.result === "already";
          if (!scan || !differs) return [];
          return [
            {
              key: each.key,
              kind: scan.kind,
              ticket:
                before?.tickets.find((ticket) => ticket.id === each.ticketId) ??
                null,
              result: each.result,
              checkedInAt: each.checkedInAt,
              checkedInBy: each.checkedInBy,
            },
          ];
        });
        if (surprises.length)
          setNotices((current) => [...surprises, ...current].slice(0, 20));
      }
    } catch {
      // Offline or the server's down: kept, and sent on the next try.
    } finally {
      sending.current = false;
    }
  }, [client, id, key, keepQueue]);

  /** Every ticket read again (a scanned code the copy doesn't know). */
  const refreshAll = useCallback(async () => {
    lastFull.current = 0;
    await client.refetchQueries({ queryKey: key, exact: true });
    return client.getQueryData<DoorState>(key) ?? null;
  }, [client, key]);

  // Queued scans go with every read, and the moment the connection's back.
  useEffect(() => {
    if (query.dataUpdatedAt) void flush();
  }, [query.dataUpdatedAt, flush]);
  useEffect(() => {
    const back = () => {
      void flush().then(refreshAll);
    };
    window.addEventListener("online", back);
    return () => window.removeEventListener("online", back);
  }, [flush, refreshAll]);
  useEffect(() => {
    if (!queue.length) return;
    const timer = setInterval(() => void flush(), pollMs);
    return () => clearInterval(timer);
  }, [queue.length, flush]);

  /** A scan kept and sent: admit a ticket, or take its check-in back. */
  const enqueue = useCallback(
    (scan: QueuedScan) => {
      keepQueue([...queueRef.current, scan]);
      void flush();
    },
    [flush, keepQueue],
  );

  const tickets = useMemo(
    () => withQueue(state?.tickets ?? [], queue),
    [state?.tickets, queue],
  );
  const refused = shutOut(query.error);
  const offline = !!query.error && !refused;

  return {
    state,
    access: (state?.access ?? null) as DoorAccess | null,
    tickets,
    counts: countsOf(tickets),
    queue,
    enqueue,
    refreshAll,
    notices,
    dismissNotice: (noticeKey: string) =>
      setNotices((current) => current.filter((n) => n.key !== noticeKey)),
    sendError,
    loading: query.isPending,
    refused,
    offline,
    error: query.error,
    /** When the server last answered, or the saved copy's time. */
    syncedAt: query.dataUpdatedAt || saved?.savedAt || 0,
  };
}

export type Door = ReturnType<typeof useDoor>;
