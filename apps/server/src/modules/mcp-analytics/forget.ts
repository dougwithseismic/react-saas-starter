/*
 * A deleted account, taken out of the agent tool call log (PRD 113): its
 * calls lose the caller key that named it (u:<user id>), any captured
 * arguments and response, and what its agents said it was doing (part B);
 * what its agents asked for with request_capability goes, ratings too.
 * user_id is nulled by its foreign key; the daily
 * rollups only ever held counts. Sample calls (part A2) are left as they
 * are: their caller is a made-up person, whether or not the demo's sample
 * account of that name is there.
 */
import { and, type Database, eq, not, schema } from "@repo/db";
import { userCallerKey } from "./client.js";
import { realCalls, sampleRequests } from "./samples.js";

/** Run before the user row goes (Better Auth's delete hook). */
export async function forgetMcpCaller(db: Database, userId: string) {
  const { agentToolCalls: calls, agentCapabilityRequests: requests } = schema;
  const key = userCallerKey(userId);
  await db
    .update(calls)
    .set({
      callerKey: null,
      arguments: null,
      response: null,
      intent: null,
      intentSource: null,
    })
    .where(and(eq(calls.callerKey, key), realCalls));
  await db
    .delete(requests)
    .where(and(eq(requests.callerKey, key), not(sampleRequests)));
}
