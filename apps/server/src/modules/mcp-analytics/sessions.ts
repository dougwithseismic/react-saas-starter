/*
 * Agent sessions without server sessions (PRD 113). A client that names its
 * conversation (Mcp-Session-Id, or a conversation id in `_meta`) gets that
 * as its session. Otherwise calls by one caller from one harness less than
 * 30 minutes apart share a session: the latest one is looked up in the
 * call log (so it holds across servers) and remembered here for a moment,
 * so calls made at once don't each start their own. A derived key carries
 * when its session started (d:<ms in base 36>.<random>), which PostHog's
 * session id is built from.
 */
import { createHash, randomBytes } from "node:crypto";
import { mcpAnalyticsLimits } from "@repo/contracts";

/** The latest derived session of this caller and harness since `since`. */
type LatestSession = (
  callerKey: string,
  harness: string,
  since: Date,
) => Promise<string | null>;

const remembered = 5000;

const gapMs = mcpAnalyticsLimits.sessionGapMs;

export function createSessions(latest: LatestSession, now: () => Date) {
  const recent = new Map<string, { key: Promise<string>; at: number }>();
  return function sessionFor(
    callerKey: string,
    harness: string,
    conversationId: string | null,
  ): Promise<string> {
    if (conversationId) {
      const hash = createHash("sha256")
        .update(`${callerKey}\n${harness}\n${conversationId}`)
        .digest("base64url")
        .slice(0, 22);
      return Promise.resolve(`c:${hash}`);
    }
    const id = `${callerKey}\n${harness}`;
    const at = now().getTime();
    const known = recent.get(id);
    recent.delete(id);
    if (known && at - known.at < gapMs) {
      recent.set(id, { key: known.key, at });
      return known.key;
    }
    const fresh = () =>
      `d:${at.toString(36)}.${randomBytes(16).toString("base64url")}`;
    const key = latest(callerKey, harness, new Date(at - gapMs))
      .then((found) => found ?? fresh())
      .catch(fresh);
    recent.set(id, { key, at });
    if (recent.size > remembered) {
      const oldest = recent.keys().next().value;
      if (oldest !== undefined) recent.delete(oldest);
    }
    return key;
  };
}

/** When a derived session started, from its key; null for a client's own. */
export function derivedStart(key: string) {
  const match = /^d:([0-9a-z]{1,11})\./.exec(key);
  return match?.[1] ? Number.parseInt(match[1], 36) : null;
}
