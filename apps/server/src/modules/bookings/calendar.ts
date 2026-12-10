/*
 * The host's calendar (PRD 153, part B): their private calendar address
 * (an iCal feed: Google's "Secret address in iCal format", Outlook's ICS
 * link, iCloud's public calendar), read on a schedule for its busy times,
 * which come off the open times on the booking page.
 *
 * The address is a secret: anyone holding it reads the whole calendar.
 * Nothing here logs it, and errors carry plain words for the host, never
 * the address. The host types it, so it's read like a webhook is sent:
 * through the webhooks' address guard (public addresses only, https on
 * 443 or 8443), the connection pinned to the address that was checked, a
 * redirect followed only after its own check, no cookies, at most 5 MB in
 * one 10-second deadline.
 *
 * The file is read for its busy times (calendar-parse.ts) in a worker
 * thread, ended after 5 seconds: one repeating event can keep ical.js
 * busy for ever, and it mustn't hold up the server's other requests. A
 * read that's ended is a failed read, like any other.
 */
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import type { LookupFunction } from "node:net";
import { Worker, type WorkerOptions } from "node:worker_threads";
import {
  type AddressPolicy,
  type ResolvedAddress,
  refusedAddress,
  resolveTarget,
  WebhookAddressError,
} from "../webhooks/address.js";
import {
  CalendarError,
  type CalendarRead,
  type CalendarWorkerInput,
  type CalendarWorkerMessage,
  type ParseOptions,
  parseLimits,
} from "./calendar-parse.js";

export {
  busyFromCalendar,
  type CalendarBlock,
  CalendarError,
  type CalendarRead,
  type ParseOptions,
} from "./calendar-parse.js";

/** Reads a calendar's address to its text; replaceable in tests. */
export type CalendarReader = (url: string) => Promise<string>;

/** Reads a calendar file's busy times; replaceable in tests. */
export type CalendarParser = (
  text: string,
  options: ParseOptions,
) => Promise<CalendarRead>;

export const calendarLimits = {
  /** The whole read, redirects included. */
  timeoutMs: 10_000,
  maxBytes: 5 * 1024 * 1024,
  redirects: 3,
  /** How often the server reads it. */
  everyMinutes: 15,
  /** How far ahead busy times are kept: past any type's horizon. */
  aheadDays: 190,
  /** The worker's time to load, then to read the file, before it's ended. */
  startMs: 10_000,
  parseMs: 5_000,
  /** The most memory the worker may take. */
  workerMb: 256,
  ...parseLimits,
} as const;

/** The address to read: `webcal://` is https. */
export const calendarTarget = (raw: string) =>
  raw.trim().replace(/^webcal:\/\//i, "https://");

class TimedOut extends Error {
  override name = "TimeoutError";
}

type Answer =
  | { kind: "moved"; location: string }
  | { kind: "status"; status: number }
  | { kind: "body"; text: string };

/** One GET to the pinned address, within `remainingMs`. */
function getOnce(
  url: URL,
  pinned: ResolvedAddress,
  remainingMs: number,
  maxBytes: number,
): Promise<Answer> {
  const lookup = ((_hostname, options, callback) => {
    if (options.all) callback(null, [pinned]);
    else callback(null, pinned.address, pinned.family);
  }) as LookupFunction;
  const send = url.protocol === "http:" ? httpRequest : httpsRequest;
  return new Promise((resolve, reject) => {
    let settled = false;
    const settle = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    };
    const request = send(
      url,
      {
        method: "GET",
        headers: {
          accept: "text/calendar, text/plain;q=0.8, */*;q=0.5",
          "user-agent": "Mozilla/5.0 (compatible; BookingCalendar/1.0)",
        },
        lookup,
        agent: false,
      },
      (response) => {
        const status = response.statusCode ?? 0;
        const location = response.headers.location;
        if (status >= 300 && status < 400 && location) {
          response.destroy();
          settle(() => resolve({ kind: "moved", location }));
          return;
        }
        if (status < 200 || status >= 300) {
          response.destroy();
          settle(() => resolve({ kind: "status", status }));
          return;
        }
        const declared = Number(response.headers["content-length"]);
        const tooBig = () =>
          new CalendarError(
            "Your calendar is larger than 5 MB, more than we read. Share a calendar with fewer events.",
          );
        if (Number.isFinite(declared) && declared > maxBytes) {
          response.destroy();
          settle(() => reject(tooBig()));
          return;
        }
        const chunks: Buffer[] = [];
        let total = 0;
        response.on("data", (chunk: Buffer) => {
          total += chunk.length;
          if (total > maxBytes) {
            response.destroy();
            request.destroy();
            settle(() => reject(tooBig()));
            return;
          }
          chunks.push(chunk);
        });
        response.on("end", () =>
          settle(() =>
            resolve({
              kind: "body",
              text: Buffer.concat(chunks).toString("utf8"),
            }),
          ),
        );
        response.on("error", (error) => settle(() => reject(error)));
      },
    );
    const timer = setTimeout(
      () => request.destroy(new TimedOut()),
      Math.max(1, remainingMs),
    );
    request.on("error", (error) => settle(() => reject(error)));
    request.end();
  });
}

const statusWords = (status: number) =>
  status === 401 || status === 403
    ? `Your calendar refused the address (HTTP ${status}). Copy its private address again: it may have been reset.`
    : status === 404 || status === 410
      ? `Nothing is at that address any more (HTTP ${status}). Copy your calendar's private address again.`
      : `Your calendar's server answered HTTP ${status}. We'll try again.`;

/**
 * A reader through the address guard. Throws CalendarError with words
 * for the host; never logs or returns the address.
 */
export function createCalendarReader(
  policy: AddressPolicy = {},
  limits: { timeoutMs?: number; maxBytes?: number } = {},
): CalendarReader {
  const timeoutMs = limits.timeoutMs ?? calendarLimits.timeoutMs;
  const maxBytes = limits.maxBytes ?? calendarLimits.maxBytes;
  return async (raw) => {
    const started = performance.now();
    const remaining = () =>
      Math.max(0, timeoutMs - (performance.now() - started));
    let address = calendarTarget(raw);
    for (let hop = 0; hop <= calendarLimits.redirects; hop++) {
      let target: Awaited<ReturnType<typeof resolveTarget>>;
      try {
        target = await resolveTarget(address, {
          ...policy,
          allowHttp: false,
          timeoutMs: remaining(),
        });
      } catch (error) {
        if (error instanceof WebhookAddressError)
          throw new CalendarError(
            error.message === refusedAddress
              ? "We can't read that address. Use your calendar's public https:// address"
              : error.message,
            true,
            error.detail,
          );
        throw error;
      }
      const [pinned] = target.addresses;
      if (!pinned) throw new CalendarError("We can't read that address", true);
      let answer: Answer;
      try {
        answer = await getOnce(target.url, pinned, remaining(), maxBytes);
      } catch (error) {
        if (error instanceof CalendarError) throw error;
        if (error instanceof TimedOut || remaining() <= 0)
          throw new CalendarError(
            "Your calendar took longer than 10 seconds to answer. We'll try again.",
            false,
            "timed out",
          );
        const code = (error as { code?: string }).code ?? "network error";
        throw new CalendarError(
          "We couldn't reach your calendar's server. We'll try again.",
          false,
          code,
        );
      }
      if (answer.kind === "moved") {
        const next = URL.parse(answer.location, target.url);
        if (!next)
          throw new CalendarError(statusWords(502), false, "bad redirect");
        address = next.href;
        continue;
      }
      if (answer.kind === "status")
        throw new CalendarError(
          statusWords(answer.status),
          false,
          `HTTP ${answer.status}`,
        );
      return answer.text;
    }
    throw new CalendarError(
      "Your calendar's address sent us on too many redirects.",
      false,
      "too many redirects",
    );
  };
}

/* Reading the file, in a worker -------------------------------------------- */

/**
 * Starts the worker beside this file: calendar-worker.mjs beside the
 * server's bundle once built. From the source (dev and tests run
 * TypeScript through tsx), calendar-worker.ts, with tsx's loader
 * registered in the worker first: a worker doesn't get it from its parent.
 */
function startWorker(options: WorkerOptions) {
  if (!import.meta.url.endsWith(".ts"))
    return new Worker(
      new URL("./calendar-worker.mjs", import.meta.url),
      options,
    );
  const loader = JSON.stringify(import.meta.resolve("tsx/esm/api"));
  const file = JSON.stringify(
    new URL("./calendar-worker.ts", import.meta.url).href,
  );
  return new Worker(
    `import(${loader}).then((tsx) => { tsx.register(); return import(${file}); });`,
    { ...options, eval: true },
  );
}

const failedRead = "Your calendar couldn't be read. We'll try again.";

/**
 * Reads calendar files in a worker thread that's ended when it takes too
 * long (`parseMs` once loaded, `startMs` to load) or takes too much
 * memory: either is a failed read, with words for the host.
 */
export function parseInWorker(
  limits: { parseMs?: number; startMs?: number } = {},
): CalendarParser {
  const parseMs = limits.parseMs ?? calendarLimits.parseMs;
  const startMs = limits.startMs ?? calendarLimits.startMs;
  const seconds = Math.max(1, Math.round(parseMs / 1000));
  const tooSlow = () =>
    new CalendarError(
      `Your calendar took longer than ${seconds === 1 ? "a second" : `${seconds} seconds`} to read, so we stopped. A repeating event with an unusual rule can do this.`,
      false,
      "took too long to read",
    );
  return (text, options) =>
    new Promise<CalendarRead>((resolve, reject) => {
      const input: CalendarWorkerInput = { text, options };
      let worker: Worker;
      try {
        worker = startWorker({
          workerData: input,
          resourceLimits: { maxOldGenerationSizeMb: calendarLimits.workerMb },
        });
      } catch (error) {
        reject(
          new CalendarError(
            failedRead,
            false,
            error instanceof Error ? error.name : "worker failed",
          ),
        );
        return;
      }
      let settled = false;
      let timer: NodeJS.Timeout | undefined;
      const finish = (settle: () => void) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        void worker.terminate();
        settle();
      };
      timer = setTimeout(
        () =>
          finish(() =>
            reject(new CalendarError(failedRead, false, "worker didn't load")),
          ),
        startMs,
      );
      worker.on("message", (message: CalendarWorkerMessage) => {
        if (message.kind === "started") {
          clearTimeout(timer);
          timer = setTimeout(() => finish(() => reject(tooSlow())), parseMs);
        } else if (message.kind === "read") finish(() => resolve(message.read));
        else
          finish(() =>
            reject(new CalendarError(message.message, false, message.detail)),
          );
      });
      worker.on("error", (error: Error & { code?: string }) =>
        finish(() =>
          reject(
            error.code === "ERR_WORKER_OUT_OF_MEMORY"
              ? new CalendarError(
                  "Your calendar needed more memory to read than we allow. Share a calendar with fewer events.",
                  false,
                  "out of memory",
                )
              : new CalendarError(failedRead, false, error.name),
          ),
        ),
      );
      worker.on("exit", (code) =>
        finish(() =>
          reject(new CalendarError(failedRead, false, `worker exited ${code}`)),
        ),
      );
    });
}
