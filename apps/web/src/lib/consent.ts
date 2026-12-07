/*
 * Cookie consent in the browser (PRD 80, part D). The server writes the
 * banner's mode into every page as <meta name="site-consent">, so this knows
 * before any analytics starts. A page without the tag (the dev server, or
 * the plain app shell when rendering failed) asks the server, and nothing is
 * tracked until it answers. With opt-in on, nothing is tracked and no custom
 * code runs until the visitor says yes; the server holds back the visitor id
 * on its side too (see the consent module there). Marketing tags (Meta's
 * pixel) ask more: `marketingAllowed` needs the banner in opt-in and a yes,
 * so with the banner off or only a notice they never load.
 */
import {
  type ConsentChoice,
  type ConsentMode,
  consentAllows,
  consentAskSchema,
  consentChoices,
  consentCookie,
  consentModes,
  marketingAllows,
} from "@repo/contracts";
import { useSyncExternalStore } from "react";

type State = {
  /** null until the page or the server says. */
  mode: ConsentMode | null;
  /** Asks only where the law expects it; `required` comes from the server. */
  regional: boolean;
  choice: ConsentChoice | null;
  /** Whether the banner asks this visitor; null until the server says. */
  required: boolean | null;
  /** Opened again from a "Cookie settings" link. */
  reopened: boolean;
};

function readMeta(): Pick<State, "mode" | "regional"> {
  const content =
    typeof document === "undefined"
      ? ""
      : (document
          .querySelector<HTMLMetaElement>('meta[name="site-consent"]')
          ?.content.trim() ?? "");
  const [mode, ...flags] = content.split(/\s+/);
  return consentModes.includes(mode as ConsentMode)
    ? { mode: mode as ConsentMode, regional: flags.includes("regional") }
    : { mode: null, regional: false };
}

function readChoice(): ConsentChoice | null {
  if (typeof document === "undefined") return null;
  const value = document.cookie
    .split("; ")
    .find((part) => part.startsWith(`${consentCookie}=`))
    ?.slice(consentCookie.length + 1);
  return consentChoices.includes(value as ConsentChoice)
    ? (value as ConsentChoice)
    : null;
}

/** Who's asked, for a known mode: everyone, or (regional) the server says. */
const asks = (mode: ConsentMode, regional: boolean) =>
  mode === "off" ? false : regional ? null : true;

function initial(): State {
  const { mode, regional } = readMeta();
  return {
    mode,
    regional,
    choice: readChoice(),
    required: mode === null ? null : asks(mode, regional),
    reopened: false,
  };
}

let state = initial();
const listeners = new Set<() => void>();
const allowListeners = new Set<() => void>();
const revokeListeners = new Set<() => Promise<boolean> | boolean>();

function set(next: Partial<State>) {
  const was = allowed();
  state = { ...state, ...next };
  for (const listener of listeners) listener();
  if (!was && allowed()) for (const listener of allowListeners) listener();
}

/** Whether analytics, A/B tests and custom code may run for this visitor. */
export function allowed(current: State = state) {
  return (
    current.mode !== null &&
    consentAllows(current.mode, current.choice, current.required)
  );
}

/**
 * Whether marketing tags (Meta's pixel) may run: the banner asks (opt-in)
 * and the visitor said yes, or the regional banner doesn't ask them.
 */
export function marketingAllowed(current: State = state) {
  return (
    current.mode !== null &&
    marketingAllows(current.mode, current.choice, current.required)
  );
}

/** Whether the visitor has answered what the banner shows them. */
function answered(current: State) {
  return current.mode === "notice"
    ? current.choice !== null
    : current.choice === "yes" || current.choice === "no";
}

/** Called once tracking becomes allowed (a yes, or a region that doesn't ask). */
export function onAllowed(listener: () => void) {
  allowListeners.add(listener);
  return () => allowListeners.delete(listener);
}

/**
 * Called when a visitor who said yes says no: stop what started. A listener
 * answers true when only a fresh page load can take it back.
 */
export function onRevoked(listener: () => Promise<boolean> | boolean) {
  revokeListeners.add(listener);
  return () => revokeListeners.delete(listener);
}

// The server knows the mode and the visitor's country; the page may not.
// Asked once per page load, and only when the answer matters.
let asked = false;
function askServer() {
  if (asked) return;
  const unknown = state.mode === null;
  if (!unknown && (state.required !== null || answered(state))) return;
  asked = true;
  fetch("/api/site/consent", { credentials: "same-origin" })
    .then((response) => (response.ok ? response.json() : null))
    .then((body: unknown) => {
      const parsed = consentAskSchema.safeParse(body);
      if (parsed.success) set(parsed.data);
      // Not known: allow nothing and show nothing. A known mode asks.
      else if (!unknown) set({ required: true });
    })
    .catch(() => {
      if (!unknown) set({ required: true });
    });
}
if (typeof window !== "undefined") askServer();

/**
 * Keeps the visitor's answer (the server sets the cookie) and closes the
 * banner. A no after a yes stops what had started, reloading the page when
 * the site's own code ran.
 */
export async function choose(choice: ConsentChoice) {
  const was = allowed();
  set({ choice, reopened: false });
  const saved = fetch("/api/site/consent", {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ choice }),
  }).catch(() => {
    /* The answer still holds for this page; the banner asks again next time. */
  });
  if (!was || allowed()) return saved;
  const reload = await Promise.all(
    [...revokeListeners].map((listener) => listener()),
  );
  await saved;
  if (reload.some(Boolean)) window.location.reload();
}

/** Shows the banner again, for a "Cookie settings" link. */
export function reopen() {
  if (state.mode && state.mode !== "off") set({ reopened: true });
}

/** Closes a reopened banner without changing the answer. */
export function dismiss() {
  set({ reopened: false });
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const snapshot = () => state;
// The server render, and hydration, neither show the banner nor allow
// anything: custom code that ran early couldn't be taken back.
const serverState: State = {
  mode: null,
  regional: false,
  choice: null,
  required: null,
  reopened: false,
};

/** The banner's state, for React. */
export function useConsent() {
  const current = useSyncExternalStore(subscribe, snapshot, () => serverState);
  return {
    ...current,
    allowed: allowed(current),
    marketing: marketingAllowed(current),
    showing:
      current.mode !== null &&
      current.mode !== "off" &&
      (current.reopened || (!answered(current) && current.required === true)),
    /**
     * The regional banner, unanswered, before the server says whether it
     * asks this visitor: what waits for the banner's answer waits for this.
     */
    deciding:
      current.mode !== null &&
      current.mode !== "off" &&
      !answered(current) &&
      current.required === null,
  };
}
