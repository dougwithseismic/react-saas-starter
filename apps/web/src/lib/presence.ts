/*
 * Counted, never listed (PRD 141): a visitor the opt-in cookie banner
 * hasn't had a yes from still counts in Admin → Live's total. Their tab
 * says it's open with a random id made when the page loaded and kept in
 * its memory only: no cookie, no storage, no page or referrer, and the
 * server keeps the count in memory without storing anything. It says so
 * once it's visible, then after each minute it stays visible (a hidden tab
 * says nothing), and says it left when it closes or the visitor says yes,
 * when their events list them instead.
 */
import { liveLimits } from "@repo/contracts";
import { postJson } from "./beacon";

const tab =
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : null;

/** Starts saying this tab is open; the cleanup says it left. */
export function watchPresence(
  send: (body: { tab: string; left?: true }) => void = (body) =>
    postJson("/api/presence", body),
  id: string | null = tab,
) {
  if (!id) return () => {};
  let visible = 0;
  const check = () => {
    if (document.visibilityState !== "visible") return;
    // Once on becoming visible, then each minute it stays so.
    if (visible % liveLimits.beatSeconds === 0) send({ tab: id });
    visible += 1;
  };
  check();
  const timer = setInterval(check, 1000);
  const leave = () => send({ tab: id, left: true });
  window.addEventListener("pagehide", leave);
  return () => {
    clearInterval(timer);
    window.removeEventListener("pagehide", leave);
    leave();
  };
}
