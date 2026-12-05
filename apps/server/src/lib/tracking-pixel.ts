/*
 * Email open pixels, the newsletter's and automations' (PRD 123, part B):
 * the 1×1 GIF they answer with, never cached so each open reaches the
 * server, who loaded it, and whether that looks like a scanner rather than
 * a person.
 */
import type { Context } from "hono";
import { CLIENT_IP_HEADER } from "./client-ip.js";

const gif = Buffer.from(
  "R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7",
  "base64",
);

/** The pixel itself. */
export const pixelResponse = (c: Context) =>
  c.body(gif, 200, {
    "Content-Type": "image/gif",
    "Cache-Control": "no-store, max-age=0",
  });

export type PixelVisitor = { agent?: string; ip?: string };

/** Who loaded a pixel or followed a link. */
export const visitorOf = (c: Context): PixelVisitor => ({
  agent: c.req.header("user-agent"),
  ip: c.req.header(CLIENT_IP_HEADER),
});

/** Opens and clicks this soon after sending are a scanner's. */
const machineWindowMs = 10_000;
const machineAgent =
  /bot|crawl|spider|preview|scan|proofpoint|mimecast|barracuda|safelinks|python|curl|wget|go-http|headless|java\//i;

/** A scanner's open or click: its user agent, or too soon after sending. */
export const byMachine = (
  agent: string | undefined,
  sentAt: Date | null,
  at: Date,
) =>
  machineAgent.test(agent ?? "") ||
  (!!sentAt && at.getTime() - sentAt.getTime() < machineWindowMs);
