/*
 * Offline courses' upkeep (PRD 137), drawn once from the router's root.
 * With a session and a connection: progress made offline is sent, and
 * saves not checked for six hours are checked against the server (a
 * changed lesson saved again, ended access removed). Another member signed
 * in on this device: what the last one saved is forgotten. It draws
 * nothing, and does nothing on a device with no saves and nothing waiting.
 */
import { offlineRefreshMs } from "@repo/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { sessionOptions } from "../auth/queries";
import { forgetAll, load, snapshot, supported } from "./store";

let checking = false;

/** Checks each save of this member's that's due, one at a time. */
async function checkSaves(userId: string) {
  if (checking) return;
  checking = true;
  try {
    const due = snapshot().saves.filter(
      (save) =>
        save.userId === userId &&
        Date.now() - save.checkedAt >= offlineRefreshMs,
    );
    if (due.length === 0) return;
    // Loaded only when there's something to check: it's the player's code.
    const { refreshSave } = await import("./save");
    for (const save of due) {
      if (!navigator.onLine) break;
      await refreshSave(save).catch(() => undefined);
    }
  } finally {
    checking = false;
  }
}

export function OfflineHost() {
  const client = useQueryClient();
  const session = useQuery(sessionOptions);
  // Only a session the server confirmed: offline, the session can't be read.
  const known = session.isSuccess;
  const userId = session.data?.user.id ?? null;
  const { refetch } = session;
  // Opened offline, the session failed to load, and Query's own reconnect
  // never comes: it starts out assuming a connection, so the first
  // `online` event changes nothing for it. Asked again here.
  useEffect(() => {
    if (known) return;
    const retry = () => void refetch();
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [known, refetch]);
  useEffect(() => {
    if (!known || !userId || !supported()) return;
    let stopped = false;
    const upkeep = async () => {
      await load();
      if (stopped || !navigator.onLine) return;
      const { saves, queue } = snapshot();
      if (saves.length === 0 && queue.length === 0) return;
      const owners = new Set([
        ...saves.map((save) => save.userId),
        ...queue.map((entry) => entry.userId),
      ]);
      if (owners.size > 1 || !owners.has(userId)) {
        await forgetAll();
        return;
      }
      const { sendWaiting } = await import("./sync");
      await sendWaiting(userId, client).catch(() => undefined);
      await checkSaves(userId);
    };
    void upkeep();
    window.addEventListener("online", upkeep);
    return () => {
      stopped = true;
      window.removeEventListener("online", upkeep);
    };
  }, [known, userId, client]);
  return null;
}
