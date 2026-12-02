/*
 * Running the buyer's code with a deadline (PRD 105): a hook, a guard or a
 * job gets an AbortSignal that fires when its time is up (or, for a job,
 * when the server shuts down), and whatever it was doing stops counting.
 * The code itself can't be stopped, so `ended` says when it really ends.
 * Shared by the worker, the jobs and the test helper.
 */
import { hookLimits } from "@repo/contracts";

class TimedOut extends Error {
  constructor(ms: number) {
    super(`Took longer than ${ms / 1000} s, its time limit`);
    this.name = "TimedOut";
  }
}

/**
 * Runs `task`, rejecting with TimedOut (and aborting) after `ms`. `stop`
 * aborts its signal early (a job's at shutdown). `ended` settles when the
 * task itself does, which may be after the deadline.
 */
function withDeadline<T>(
  task: (signal: AbortSignal) => T | Promise<T>,
  ms: number,
  stop?: AbortSignal,
): { result: Promise<Awaited<T>>; ended: Promise<void> } {
  const controller = new AbortController();
  const stopped = () => controller.abort(stop?.reason);
  if (stop?.aborted) stopped();
  else stop?.addEventListener("abort", stopped, { once: true });
  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const error = new TimedOut(ms);
      controller.abort(error);
      reject(error);
    }, ms);
  });
  const running = Promise.resolve().then(() => task(controller.signal));
  const ended = running.then(
    () => {},
    () => {},
  );
  void ended.finally(() => stop?.removeEventListener("abort", stopped));
  return {
    result: Promise.race([running, deadline]).finally(() =>
      clearTimeout(timer),
    ),
    ended,
  };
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

/**
 * Runs one hook, guard or job and says how it went; never throws. After a
 * time out, `ended` settles when the code really stops.
 */
export async function attemptTask(
  task: (signal: AbortSignal) => unknown,
  timeoutMs: number,
  { stop }: { stop?: AbortSignal } = {},
): Promise<Outcome & { thrown?: unknown; ended: Promise<void> }> {
  const started = performance.now();
  const elapsed = () => Math.round(performance.now() - started);
  const { result, ended } = withDeadline(task, timeoutMs, stop);
  try {
    await result;
    return {
      outcome: "succeeded",
      durationMs: elapsed(),
      error: null,
      stack: null,
      ended,
    };
  } catch (thrown) {
    const timedOut = thrown instanceof TimedOut;
    return {
      outcome: timedOut ? "timed_out" : "failed",
      durationMs: elapsed(),
      error: timedOut ? thrown.message : describeError(thrown),
      stack: timedOut ? null : trimStack(thrown),
      thrown,
      ended,
    };
  }
}
