/*
 * Agent sessions without server sessions (PRD 113). A client that names its
 * conversation (Mcp-Session-Id, or a conversation id in `_meta`) gets that
 * as its session. Otherwise calls by one caller from one harness less than
 * 30 minutes apart share a session, read from the call log alone, never
 * from one server's memory, so every server gives a call the same one:
 *
 * - A call joins the session of the earliest derived call the log has from
 *   its caller and harness in the 30 minutes before it. Earliest, not
 *   latest, so if two servers ever started two sessions at once, every
 *   later call joins the first.
 * - With none, it starts one whose key comes from the caller, the harness
 *   and the 30-minute window it starts in (d:<window start in base 36>.
 *   <hash>), so two servers starting one at the same moment agree. Two runs
 *   of calls are at least 30 minutes apart, so they never share a window.
 *
 * The window's start is the session's start as PostHog's session id has it:
 * at or before its first call, and less than 30 minutes before.
 */
import { createHash } from "node:crypto";
import { mcpAnalyticsLimits } from "@repo/contracts";

/** The earliest derived session of this caller and harness since `since`. */
type EarliestSession = (
  callerKey: string,
  harness: string,
  since: Date,
) => Promise<string | null>;

const gapMs = mcpAnalyticsLimits.sessionGapMs;

const hashOf = (text: string) =>
  createHash("sha256").update(text).digest("base64url").slice(0, 22);

/**
 * The key of a derived session that starts at `at`: the same on every
 * server for the same caller, harness and 30-minute window.
 */
export function derivedKey(callerKey: string, harness: string, at: number) {
  const start = Math.floor(at / gapMs) * gapMs;
  return `d:${start.toString(36)}.${hashOf(`${callerKey}\n${harness}\n${start}`)}`;
}

/** The session of a client that names its conversation. */
export const conversationKey = (
  callerKey: string,
  harness: string,
  conversationId: string,
) => `c:${hashOf(`${callerKey}\n${harness}\n${conversationId}`)}`;

export function createSessions(earliest: EarliestSession) {
  /** The session of a call at `at` (ms). */
  return async function sessionFor(
    callerKey: string,
    harness: string,
    conversationId: string | null,
    at: number,
  ): Promise<string> {
    if (conversationId)
      return conversationKey(callerKey, harness, conversationId);
    const found = await earliest(
      callerKey,
      harness,
      new Date(at - gapMs),
    ).catch(() => null);
    return found ?? derivedKey(callerKey, harness, at);
  };
}

/** When a derived session started, from its key; null for a client's own. */
export function derivedStart(key: string) {
  const match = /^d:([0-9a-z]{1,11})\./.exec(key);
  return match?.[1] ? Number.parseInt(match[1], 36) : null;
}
