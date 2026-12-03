/*
 * A deleted account, taken out of the agent tool call log (PRD 113): its
 * calls lose the caller key that named it (u:<user id>), and any captured
 * arguments and response. user_id is nulled by its foreign key; the daily
 * rollups only ever held counts. Sample calls (part A2) are left as they
 * are: their caller is a made-up person, whether or not the demo's sample
 * account of that name is there.
 */
import { and, type Database, eq, schema } from "@repo/db";
import { userCallerKey } from "./client.js";
import { realCalls } from "./samples.js";

/** Run before the user row goes (Better Auth's delete hook). */
export async function forgetMcpCaller(db: Database, userId: string) {
  const { agentToolCalls: calls } = schema;
  await db
    .update(calls)
    .set({ callerKey: null, arguments: null, response: null })
    .where(and(eq(calls.callerKey, userCallerKey(userId)), realCalls));
}
