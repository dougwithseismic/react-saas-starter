/*
 * The site audit's check of links to other sites (PRD 82, part B). Pages
 * link to addresses an admin typed, so each goes through the webhooks'
 * address guard (address.ts): public addresses only, the connection pinned
 * to the address that was checked, redirects never followed. A HEAD first,
 * then a GET when HEAD isn't answered well (some servers refuse HEAD); the
 * GET's body is never read. No cookies or credentials are sent, and one
 * deadline covers DNS and both requests.
 */
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import type { LookupFunction } from "node:net";
import { siteAuditLimits } from "@repo/contracts";
import {
  type AddressPolicy,
  type ResolvedAddress,
  resolveTarget,
} from "../webhooks/address.js";

/**
 * What an address on another site did: answered (2xx or 3xx), isn't there
 * (404 or 410), or couldn't be reached, with why in a few words.
 */
export type LinkCheck =
  | { status: "ok" }
  | { status: "broken"; code: number }
  | { status: "unreachable"; reason: string };

/** Checks one address; replaceable in tests. Never throws. */
export type LinkProbe = (url: string) => Promise<LinkCheck>;

/** A request that timed out, as the deadline aborts it. */
class TimedOut extends Error {
  override name = "TimeoutError";
}

const timeoutText = (ms: number) => {
  const seconds = Math.max(1, Math.round(ms / 1000));
  return `it didn't answer within ${seconds} second${seconds === 1 ? "" : "s"}`;
};

/** Why a request failed, as the end of "couldn't be reached: …". */
function reason(error: unknown, timeoutMs: number) {
  if (error instanceof TimedOut) return timeoutText(timeoutMs);
  const code =
    error instanceof Error && "code" in error ? String(error.code) : "";
  if (code === "ECONNREFUSED") return "the site refused the connection";
  if (code === "ECONNRESET" || code === "EPIPE")
    return "the site closed the connection";
  if (code === "EHOSTUNREACH" || code === "ENETUNREACH")
    return "the site's server can't be reached";
  if (code.startsWith("ERR_TLS") || code.includes("CERT"))
    return "its security certificate isn't valid";
  return code ? `the request failed (${code})` : "the request failed";
}

/** One request without a body; resolves with the status, never reads the body. */
function statusOf(
  url: URL,
  method: "HEAD" | "GET",
  pinned: ResolvedAddress,
  remainingMs: number,
  userAgent: string,
): Promise<number> {
  const lookup = ((_hostname, options, callback) => {
    if (options.all) callback(null, [pinned]);
    else callback(null, pinned.address, pinned.family);
  }) as LookupFunction;
  const send = url.protocol === "https:" ? httpsRequest : httpRequest;
  return new Promise<number>((resolve, reject) => {
    let settled = false;
    const request = send(
      url,
      {
        method,
        // Only what a browser would send to open the page: no cookies, no
        // credentials, no referrer.
        headers: {
          accept: "text/html,application/xhtml+xml,*/*;q=0.8",
          "user-agent": userAgent,
        },
        lookup,
        agent: false,
      },
      (response) => {
        settled = true;
        clearTimeout(timer);
        resolve(response.statusCode ?? 0);
        // The status is all that's wanted: drop the connection unread.
        response.destroy();
        request.destroy();
      },
    );
    const timer = setTimeout(() => {
      request.destroy(new TimedOut());
    }, remainingMs);
    request.on("error", (error) => {
      clearTimeout(timer);
      if (!settled) reject(error);
    });
    request.end();
  });
}

const fine = (code: number) => code >= 200 && code < 400;
const gone = (code: number) => code === 404 || code === 410;

/**
 * A probe through the address guard. `policy` is the webhooks' (with
 * `allowLocal` for a local test server); plain http is allowed on its
 * standard port, as visitors can open it.
 */
export function createLinkProbe(
  policy: AddressPolicy = {},
  {
    timeoutMs = siteAuditLimits.externalTimeoutSeconds * 1000,
    userAgent = "Mozilla/5.0 (compatible; SiteAudit/1.0; link check)",
  }: { timeoutMs?: number; userAgent?: string } = {},
): LinkProbe {
  return async (raw) => {
    const started = performance.now();
    const remaining = () =>
      Math.max(0, timeoutMs - (performance.now() - started));
    let target: Awaited<ReturnType<typeof resolveTarget>>;
    try {
      target = await resolveTarget(raw, {
        ...policy,
        allowHttp: true,
        timeoutMs: remaining(),
      });
    } catch {
      // One answer for "doesn't resolve" and "resolves somewhere private",
      // as webhooks give, so the audit can't map the server's network.
      return {
        status: "unreachable",
        reason: "its address doesn't lead to a public site",
      };
    }
    const [pinned] = target.addresses;
    if (!pinned)
      return {
        status: "unreachable",
        reason: "its address doesn't lead to a public site",
      };
    // The fragment is the browser's, never sent.
    target.url.hash = "";
    let head: number | null = null;
    try {
      head = await statusOf(target.url, "HEAD", pinned, remaining(), userAgent);
      if (fine(head)) return { status: "ok" };
    } catch (error) {
      if (error instanceof TimedOut)
        return { status: "unreachable", reason: timeoutText(timeoutMs) };
      // Some servers drop HEAD; GET says for sure.
    }
    if (remaining() <= 0)
      return { status: "unreachable", reason: timeoutText(timeoutMs) };
    try {
      const code = await statusOf(
        target.url,
        "GET",
        pinned,
        remaining(),
        userAgent,
      );
      if (fine(code)) return { status: "ok" };
      if (gone(code)) return { status: "broken", code };
      return { status: "unreachable", reason: `the site answered ${code}` };
    } catch (error) {
      // HEAD's answer stands when GET can't get one.
      if (head !== null && gone(head)) return { status: "broken", code: head };
      return { status: "unreachable", reason: reason(error, timeoutMs) };
    }
  };
}

/**
 * Checks each address once, `atOnce` at a time, until `stop` says to. The
 * results are by address; those `stop` cut off are missing. `onResult`
 * hears how many are done after each.
 */
export async function probeAll(
  urls: string[],
  probe: LinkProbe,
  {
    atOnce,
    stop,
    onResult,
  }: {
    atOnce: number;
    stop: () => boolean;
    onResult?: (done: number) => void | Promise<void>;
  },
) {
  const results = new Map<string, LinkCheck>();
  let next = 0;
  const worker = async () => {
    while (next < urls.length && !stop()) {
      const url = urls[next++] as string;
      let result: LinkCheck;
      try {
        result = await probe(url);
      } catch {
        result = { status: "unreachable", reason: "the request failed" };
      }
      results.set(url, result);
      await onResult?.(results.size);
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(atOnce, urls.length) }, worker),
  );
  return results;
}
