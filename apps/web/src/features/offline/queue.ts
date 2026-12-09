/*
 * Progress made offline (PRD 137): what waits to be sent, how a new entry
 * joins what's waiting, what an answer from the server means for an entry,
 * and the progress the player shows meanwhile. Pure, so it's tested
 * without a browser.
 */
import type {
  CourseProgress,
  FormSubmitInput,
  LessonProgressInput,
} from "@repo/contracts";
import { ApiError } from "../../lib/auth-client";
import { ResponseShapeError } from "../../lib/stale-build";

type Waiting = {
  /** IndexedDB's key: the order entries were made in. */
  key?: number;
  /** Who made it: only sent while they're the one signed in. */
  userId: string;
  /** The course's address, for the progress it changes. */
  slug: string;
  lessonId: string;
  /** When it was made, in ms. */
  at: number;
};
/** A tick, or where a video was left: one per lesson, the latest winning. */
export type ProgressEntry = Waiting & {
  kind: "progress";
  input: LessonProgressInput;
};
/** A quiz try, kept with its own `attempt` id so it counts once. */
export type QuizEntry = Waiting & {
  kind: "quiz";
  formId: string;
  input: FormSubmitInput;
};
export type QueueEntry = ProgressEntry | QuizEntry;

/**
 * The entry to keep for a new one: a lesson's progress joins the entry
 * already waiting for it (its key kept, the newer values winning); a quiz
 * try is always its own.
 */
export function joined(queue: readonly QueueEntry[], next: QueueEntry) {
  if (next.kind !== "progress") return next;
  const waiting = queue.find(
    (one): one is ProgressEntry =>
      one.kind === "progress" &&
      one.userId === next.userId &&
      one.lessonId === next.lessonId,
  );
  if (!waiting) return next;
  const input: LessonProgressInput = { ...waiting.input };
  if (next.input.seconds !== undefined) input.seconds = next.input.seconds;
  if (next.input.complete !== undefined) input.complete = next.input.complete;
  return { ...next, key: waiting.key, input };
}

/**
 * What an entry's send came to:
 * - sent: the server took it (an answer this build can't read still
 *   means it was taken);
 * - dropped: refused for good (the lesson closed, the quiz out of tries);
 * - stop: signed out, so nothing more is sent until they sign in again;
 * - retry: no connection, or the server couldn't answer; tried later.
 */
export type Outcome = "sent" | "dropped" | "stop" | "retry";
export function outcomeOf(error: unknown): Exclude<Outcome, "sent"> | "sent" {
  if (error instanceof ResponseShapeError) return "sent";
  if (error instanceof ApiError) {
    if (error.status === 401) return "stop";
    if (error.status === 408 || error.status === 429 || error.status >= 500)
      return "retry";
    return "dropped";
  }
  return "retry";
}

/** Whether a request failed for want of a connection, not by an answer. */
export function isNetworkFailure(error: unknown): boolean {
  if (error instanceof ApiError || error instanceof ResponseShapeError)
    return false;
  if (error instanceof DOMException && error.name === "AbortError")
    return false;
  return (
    error instanceof TypeError ||
    (typeof navigator !== "undefined" && navigator.onLine === false)
  );
}

/** Their progress with what's waiting to be sent for the course. */
export function withWaiting(
  progress: CourseProgress,
  queue: readonly QueueEntry[],
  slug: string,
): CourseProgress {
  const mine = queue.filter(
    (one): one is ProgressEntry => one.kind === "progress" && one.slug === slug,
  );
  if (mine.length === 0) return progress;
  const completed = new Set(progress.completed);
  const positions = { ...progress.positions };
  for (const one of mine) {
    if (one.input.complete === true) completed.add(one.lessonId);
    if (one.input.complete === false) completed.delete(one.lessonId);
    if (one.input.seconds !== undefined)
      positions[one.lessonId] = one.input.seconds;
  }
  return { ...progress, completed: [...completed], positions };
}

/** "2 changes waiting to send", or null with none. */
export function waitingLabel(count: number): string | null {
  if (count === 0) return null;
  return `${count} ${count === 1 ? "change" : "changes"} waiting to send`;
}
