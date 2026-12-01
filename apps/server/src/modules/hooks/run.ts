/*
 * Running the buyer's code with a deadline (PRD 105): a hook or a guard
 * gets an AbortSignal that fires when its time is up, and whatever it was
 * doing stops counting. Shared by the worker, `pnpm hooks:fire` and the
 * test helper.
 */
import { hookLimits } from "@repo/contracts";

export class TimedOut extends Error {
  constructor(ms: number) {
    super(`Took longer than ${ms / 1000} s, its time limit`);
    this.name = "TimedOut";
  }
}

/** Runs `task`, rejecting with TimedOut (and aborting) after `ms`. */
export async function withDeadline<T>(
  task: (signal: AbortSignal) => T | Promise<T>,
  ms: number,
): Promise<Awaited<T>> {
  const controller = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const error = new TimedOut(ms);
      controller.abort(error);
      reject(error);
    }, ms);
  });
  try {
    return await Promise.race([
      Promise.resolve().then(() => task(controller.signal)),
      deadline,
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/** The error's message for the log, cut short. */
export function describeError(error: unknown) {
  const text =
    error instanceof Error
      ? error.name && error.name !== "Error"
        ? `${error.name}: ${error.message}`
        : error.message
      : String(error);
  return (text || "It threw without a message").slice(0, hookLimits.errorChars);
}

/** The top of the error's stack, for Admin → Developers. */
export function trimStack(error: unknown) {
  if (!(error instanceof Error) || !error.stack) return null;
  return error.stack
    .split("\n")
    .slice(0, hookLimits.stackLines + 1)
    .join("\n")
    .slice(0, hookLimits.errorChars * 2);
}

export type Outcome = {
  outcome: "succeeded" | "failed" | "timed_out";
  durationMs: number;
  error: string | null;
  stack: string | null;
};

/** Runs one hook or guard and says how it went; never throws. */
export async function attemptTask(
  task: (signal: AbortSignal) => unknown,
  timeoutMs: number,
): Promise<Outcome & { thrown?: unknown }> {
  const started = performance.now();
  const elapsed = () => Math.round(performance.now() - started);
  try {
    await withDeadline(task, timeoutMs);
    return {
      outcome: "succeeded",
      durationMs: elapsed(),
      error: null,
      stack: null,
    };
  } catch (thrown) {
    const timedOut = thrown instanceof TimedOut;
    return {
      outcome: timedOut ? "timed_out" : "failed",
      durationMs: elapsed(),
      error: timedOut ? thrown.message : describeError(thrown),
      stack: timedOut ? null : trimStack(thrown),
      thrown,
    };
  }
}
