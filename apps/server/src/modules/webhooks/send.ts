/*
 * One signed POST to a webhook endpoint (PRD 67). The address is checked
 * again here and the connection goes to the address that was checked, never
 * a second DNS answer. Redirects aren't followed, the endpoint has a fixed
 * time to answer, and only the start of its answer is kept.
 */
import { createHmac } from "node:crypto";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import type { LookupFunction } from "node:net";
import { webhookLimits } from "@repo/contracts";
import {
  type AddressPolicy,
  resolveTarget,
  WebhookAddressError,
} from "./address.js";

export type SendResult = {
  ok: boolean;
  statusCode: number | null;
  responseSnippet: string | null;
  error: string | null;
  /** Why an address was refused, for the server's log only. */
  detail?: string;
  durationMs: number;
};

/** HMAC-SHA256 of `timestamp.body` with the endpoint's secret, as hex. */
export function signWebhook(secret: string, timestamp: number, body: string) {
  return createHmac("sha256", secret)
    .update(`${timestamp}.${body}`)
    .digest("hex");
}

/** The signature header's value: `t=<unix seconds>,v1=<hex>`. */
export function signatureHeader(
  secret: string,
  timestamp: number,
  body: string,
) {
  return `t=${timestamp},v1=${signWebhook(secret, timestamp, body)}`;
}

// Read a little past the snippet so the cut is clean, then stop reading.
const readLimit = webhookLimits.responseSnippet * 4;

function reason(error: unknown, timeoutMs: number) {
  if (!(error instanceof Error)) return "The endpoint couldn't be reached";
  if (error.name === "TimeoutError")
    return `The endpoint didn't answer within ${Math.round(timeoutMs / 1000)} seconds`;
  const code = "code" in error ? String(error.code) : "";
  if (code === "ECONNREFUSED") return "The endpoint refused the connection";
  if (code === "ECONNRESET") return "The endpoint closed the connection";
  if (code === "EHOSTUNREACH" || code === "ENETUNREACH")
    return "The endpoint's host can't be reached";
  if (code.startsWith("ERR_TLS") || code.includes("CERT"))
    return `The endpoint's certificate was refused (${code})`;
  return code
    ? `The endpoint couldn't be reached (${code})`
    : "The endpoint couldn't be reached";
}

export async function sendWebhook({
  url,
  body,
  headers,
  policy,
  timeoutMs = webhookLimits.timeoutMs,
}: {
  url: string;
  body: string;
  headers: Record<string, string>;
  policy: AddressPolicy;
  timeoutMs?: number;
}): Promise<SendResult> {
  // One deadline for the whole attempt, DNS included, so an attempt always
  // ends well inside the worker's lease.
  const started = performance.now();
  const elapsed = () => Math.round(performance.now() - started);
  const remaining = () => Math.max(0, timeoutMs - elapsed());
  let target: Awaited<ReturnType<typeof resolveTarget>>;
  try {
    target = await resolveTarget(url, { ...policy, timeoutMs: remaining() });
  } catch (error) {
    return {
      ok: false,
      statusCode: null,
      responseSnippet: null,
      error: error instanceof Error ? error.message : "Address refused",
      detail: error instanceof WebhookAddressError ? error.detail : undefined,
      durationMs: elapsed(),
    };
  }
  const [pinned] = target.addresses;
  if (!pinned)
    return {
      ok: false,
      statusCode: null,
      responseSnippet: null,
      error: "The address didn't resolve",
      durationMs: elapsed(),
    };
  // Connect to the checked address; the host name still goes in the Host
  // header and the TLS handshake, so certificates are checked as usual.
  const lookup = ((_hostname, options, callback) => {
    if (options.all) callback(null, [pinned]);
    else callback(null, pinned.address, pinned.family);
  }) as LookupFunction;
  const send = target.url.protocol === "https:" ? httpsRequest : httpRequest;
  return new Promise<SendResult>((resolve) => {
    let settled = false;
    const finish = (result: Omit<SendResult, "durationMs">) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ ...result, durationMs: elapsed() });
    };
    const request = send(
      target.url,
      {
        method: "POST",
        headers: {
          ...headers,
          "content-type": "application/json",
          "content-length": String(Buffer.byteLength(body)),
        },
        lookup,
        agent: false,
      },
      (response) => {
        const chunks: Buffer[] = [];
        let size = 0;
        const done = () => {
          const status = response.statusCode ?? 0;
          const text = Buffer.concat(chunks).toString("utf8").trim();
          const snippet = text
            ? text.slice(0, webhookLimits.responseSnippet)
            : null;
          const ok = status >= 200 && status < 300;
          finish({
            ok,
            statusCode: status,
            responseSnippet: snippet,
            error: ok
              ? null
              : status >= 300 && status < 400
                ? `The endpoint answered ${status} (a redirect); redirects aren't followed, so use the final address`
                : `The endpoint answered ${status}`,
          });
          request.destroy();
        };
        response.on("data", (chunk: Buffer) => {
          if (size >= readLimit) return;
          chunks.push(chunk);
          size += chunk.length;
          if (size >= readLimit) done();
        });
        response.on("end", done);
        response.on("error", done);
      },
    );
    const timer = setTimeout(() => {
      const error = new Error("Timed out");
      error.name = "TimeoutError";
      request.destroy(error);
    }, remaining());
    request.on("error", (error) =>
      finish({
        ok: false,
        statusCode: null,
        responseSnippet: null,
        error: reason(error, timeoutMs),
      }),
    );
    request.end(body);
  });
}
