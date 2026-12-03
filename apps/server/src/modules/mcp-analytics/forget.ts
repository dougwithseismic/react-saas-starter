/*
 * A deleted account, taken out of the agent tool call log (PRD 113): its
 * calls lose the caller key that named it (u:<user id>), and any captured
 * arguments and response. user_id is nulled by its foreign key; the daily
 * rollups only ever held counts.
 */
import { type Database, eq, schema } from "@repo/db";
import { userCallerKey } from "./client.js";

/** Run before the user row goes (Better Auth's delete hook). */
export async function forgetMcpCaller(db: Database, userId: string) {
  const { agentToolCalls: calls } = schema;
  await db
    .update(calls)
    .set({ callerKey: null, arguments: null, response: null })
    .where(eq(calls.callerKey, userCallerKey(userId)));
}
