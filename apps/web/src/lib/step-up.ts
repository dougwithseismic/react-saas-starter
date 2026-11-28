import { adminSecurityCodes } from "@repo/contracts";
import { useSyncExternalStore } from "react";

// The passkey step-up: the server refuses an admin change unless a passkey
// opened the session in the last 15 minutes. Requests made through
// `stepUpFetch` catch that refusal, ask for the passkey (the dialog in
// features/auth/step-up-dialog.tsx answers) and send the request once more.

export type StepUpCode =
  | typeof adminSecurityCodes.passkeyRequired
  | typeof adminSecurityCodes.passkeySetupRequired;
export type StepUpPrompt = {
  id: number;
  code: StepUpCode;
  /** True once the passkey has opened a new session; false if dismissed. */
  settle: (confirmed: boolean) => void;
};

let current: StepUpPrompt | null = null;
let count = 0;
let waiting: Promise<boolean> | null = null;
const listeners = new Set<() => void>();
const emit = () => {
  for (const listener of listeners) listener();
};

/** Asks for the passkey. Refusals that arrive together share one prompt. */
export function requestStepUp(code: StepUpCode): Promise<boolean> {
  if (waiting) return waiting;
  waiting = new Promise<boolean>((resolve) => {
    count += 1;
    current = {
      id: count,
      code,
      settle: (confirmed) => {
        current = null;
        waiting = null;
        emit();
        resolve(confirmed);
      },
    };
    emit();
  });
  return waiting;
}

/** The open prompt, if any. */
export const stepUpPrompt = () => current;

export function useStepUpPrompt() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    stepUpPrompt,
    stepUpPrompt,
  );
}

const codes = new Set<string>([
  adminSecurityCodes.passkeyRequired,
  adminSecurityCodes.passkeySetupRequired,
]);

/** The step-up a refused response asks for, if that's why it was refused. */
export async function stepUpCode(
  response: Response,
): Promise<StepUpCode | null> {
  if (response.status !== 403) return null;
  const body = await response
    .clone()
    .json()
    .catch(() => null);
  const code = body?.code ?? body?.error?.code;
  return typeof code === "string" && codes.has(code)
    ? (code as StepUpCode)
    : null;
}

// A WebAuthn ceremony can't be replayed: its challenge is spent. Those
// callers start the whole ceremony again instead (see security.tsx).
const ceremony = /\/api\/auth\/passkey\/(generate-|verify-)/;

export async function stepUpFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  const response = await fetch(input, init);
  const code = await stepUpCode(response);
  if (!code || input instanceof Request) return response;
  if (ceremony.test(String(input))) return response;
  if (!(await requestStepUp(code))) return response;
  return fetch(input, init);
}
