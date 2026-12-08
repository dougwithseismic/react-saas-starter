/*
 * Counted, never listed (PRD 141): a visitor who hasn't answered the opt-in
 * cookie banner still has their open tabs counted in Admin → Live, apart
 * from the visitors. The tab says it's open with a random id made when the
 * page loaded and kept in its memory only: no cookie, no storage, no page
 * or referrer, and the server keeps the count in memory without storing
 * anything. It says so on becoming visible (and on coming back from the
 * back-forward cache), then after each minute it stays visible; a hidden
 * tab says nothing. It says it left when it closes or the visitor answers.
 * A no sends nothing at all: the router only starts this before an answer.
 */
import { liveLimits } from "@repo/contracts";
import { postJson } from "./beacon";

type Body = { tab: string; left?: true; site?: true };

const tab =
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : null;

/**
 * Starts saying this tab is open; the cleanup says it left. `site`: the
 * tab is on a site page, for the read-only demo, which counts only there.
 */
export function watchPresence(
  options: {
    site?: boolean;
    send?: (body: Body) => void;
    id?: string | null;
  } = {},
) {
  const send =
    options.send ?? ((body: Body) => postJson("/api/presence", body));
  const id = options.id === undefined ? tab : options.id;
  if (!id) return () => {};
  const here = () => send(options.site ? { tab: id, site: true } : { tab: id });
  const visible = () => document.visibilityState === "visible";
  // Seconds visible since it last said so.
  let since = 0;
  const announce = () => {
    since = 0;
    if (visible()) here();
  };
  const tick = () => {
    if (!visible()) return;
    since += 1;
    if (since >= liveLimits.beatSeconds) announce();
  };
  const changed = () => {
    if (visible()) announce();
  };
  // Back from the back-forward cache: the page didn't load again.
  const shown = (event: PageTransitionEvent) => {
    if (event.persisted) announce();
  };
  const leave = () => send({ tab: id, left: true });
  announce();
  const timer = setInterval(tick, 1000);
  document.addEventListener("visibilitychange", changed);
  window.addEventListener("pageshow", shown);
  window.addEventListener("pagehide", leave);
  return () => {
    clearInterval(timer);
    document.removeEventListener("visibilitychange", changed);
    window.removeEventListener("pageshow", shown);
    window.removeEventListener("pagehide", leave);
    leave();
  };
}
