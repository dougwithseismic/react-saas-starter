/*
 * Reads one calendar file for its busy times, in a worker thread
 * (calendar.ts, `parseInWorker`), so a file that keeps ical.js busy for
 * ever only keeps this thread busy, and calendar.ts ends it. It's given
 * the file's text, never its address. Built on its own (tsdown.config.ts).
 */
import { parentPort, workerData } from "node:worker_threads";
import {
  busyFromCalendar,
  CalendarError,
  type CalendarWorkerInput,
  type CalendarWorkerMessage,
} from "./calendar-parse.js";

const post = (message: CalendarWorkerMessage) =>
  parentPort?.postMessage(message);

const { text, options } = workerData as CalendarWorkerInput;
// Loaded: the reading's own time limit starts now.
post({ kind: "started" });
try {
  post({ kind: "read", read: busyFromCalendar(text, options) });
} catch (error) {
  post(
    error instanceof CalendarError
      ? { kind: "failed", message: error.message, detail: error.detail }
      : {
          kind: "failed",
          message: "Your calendar couldn't be read. We'll try again.",
          detail: error instanceof Error ? error.name : "Error",
        },
  );
}
