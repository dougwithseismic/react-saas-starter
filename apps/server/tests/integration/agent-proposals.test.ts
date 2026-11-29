/*
 * Proposals (PRD 51): a tool that writes, set to approval, queues each call
 * until an admin approves (it then runs as them) or declines it.
 */
import assert from "node:assert/strict";
import { randomInt } from "node:crypto";
import test from "node:test";
import { createDatabase, eq, inArray, schema } from "@repo/db";
import { z } from "zod";
import type { Session } from "../../src/lib/context.js";
import {
  type AgentCaller,
  defineTool,
} from "../../src/modules/agent-tools/registry.js";
import { createAgentTools } from "../../src/modules/agent-tools/service.js";
import type { AgentToolServices } from "../../src/modules/agent-tools/tools.js";

test("a tool set to approval waits for an admin's decision", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const { db, pool } = createDatabase(process.env.TEST_DATABASE_URL ?? "");
  const name = `approval_probe_${randomInt(1e6, 9e6)}`;
  const ran: { note: string; by: string }[] = [];
  let clock = new Date();
  const proposed: string[] = [];
  const written: string[] = [];
  const agentTools = createAgentTools(db, {} as AgentToolServices, {
    now: () => clock,
    tools: [
      defineTool({
        name,
        title: "Write a note",
        description: "Writes a note.",
        audience: "admin",
        input: z.object({ note: z.string().max(20) }).strict(),
        annotations: { readOnlyHint: false, destructiveHint: false },
        async handler(input, { session }) {
          if (input.note === "boom") throw new Error("broken");
          ran.push({ note: input.note, by: session.user.id });
          return { saved: input.note };
        },
      }),
    ],
    onProposal: async (proposal) => {
      proposed.push(proposal.toolTitle);
    },
    onWrite: async (call) => {
      written.push(call.session.user.id);
    },
  });

  const suffix = crypto.randomUUID().slice(0, 8);
  const ids = { agent: `agent-${suffix}`, admin: `admin-${suffix}` };
  await db.insert(schema.user).values(
    Object.entries(ids).map(([who, id]) => ({
      id,
      name: who,
      email: `${id}@example.com`,
      role: "admin",
    })),
  );
  const caller = (id: string): AgentCaller => ({
    session: {
      user: { id, email: `${id}@example.com`, role: "admin" },
      session: {},
    } as unknown as Session,
    headers: new Headers(),
    ip: `10.9.${randomInt(0, 255)}.${randomInt(1, 254)}`,
  });
  const agent = caller(ids.agent);
  const admin = caller(ids.admin);
  const propose = async (note: string) => {
    const outcome = await agentTools.call(agent, name, { note }, "mcp");
    assert.ok(outcome.ok);
    const result = outcome.result as { status: string; proposalId: string };
    assert.equal(result.status, "pending");
    return result.proposalId;
  };
  const status = async (proposalId: string) => {
    const outcome = await agentTools.call(
      agent,
      "get_proposal",
      { proposalId },
      "mcp",
    );
    assert.ok(outcome.ok);
    return outcome.result as {
      status: string;
      result: unknown;
      reason: string | null;
    };
  };

  try {
    // Off by default, like every tool that writes; approval can't be set
    // on a tool that only reads.
    assert.equal(
      (await agentTools.list(agent)).some((tool) => tool.name === name),
      false,
    );
    await assert.rejects(
      agentTools.update("get_proposal", { mode: "approval" }, ids.admin),
      /Only tools that write/,
    );
    const updated = await agentTools.update(
      name,
      { mode: "approval" },
      ids.admin,
    );
    assert.equal(updated.mode, "approval");
    assert.equal(updated.enabled, true);
    const listed = (await agentTools.list(agent)).find(
      (tool) => tool.name === name,
    );
    assert.match(listed?.description ?? "", /Needs an admin's approval/);

    // A call is stored, not run, and admins are alerted.
    const first = await propose("hello");
    assert.deepEqual(ran, []);
    assert.deepEqual(proposed, ["Write a note"]);
    assert.equal((await status(first)).status, "pending");
    const pending = await agentTools.proposals({
      status: "pending",
      limit: 50,
    });
    const listedProposal = pending.proposals.find(
      (entry) => entry.id === first,
    );
    assert.deepEqual(listedProposal?.input, { note: "hello" });
    assert.equal(listedProposal?.user?.id, ids.agent);
    assert.equal(listedProposal?.source, "mcp");
    assert.ok(pending.pending >= 1);

    // Invalid input is refused before anything is queued.
    const invalid = await agentTools.call(
      agent,
      name,
      { note: "x".repeat(30) },
      "mcp",
    );
    assert.equal(invalid.ok, false);

    // Approving runs it as the approving admin, once.
    const approved = await agentTools.approve(first, admin);
    assert.equal(approved.status, "approved");
    assert.deepEqual(approved.result, { saved: "hello" });
    assert.equal(approved.decidedBy?.id, ids.admin);
    assert.deepEqual(ran, [{ note: "hello", by: ids.admin }]);
    assert.deepEqual(written, [ids.admin]);
    assert.deepEqual((await status(first)).result, { saved: "hello" });
    await assert.rejects(agentTools.approve(first, admin), /already approved/);
    await assert.rejects(
      agentTools.decline(first, ids.admin, null),
      /already approved/,
    );

    // Declining never runs it, and the agent sees the reason.
    const second = await propose("nope");
    const declined = await agentTools.decline(second, ids.admin, "Not now");
    assert.equal(declined.status, "declined");
    assert.equal(ran.length, 1);
    assert.equal((await status(second)).reason, "Not now");

    // A tool that fails on approval leaves the proposal failed.
    const third = await propose("boom");
    const failed = await agentTools.approve(third, admin);
    assert.equal(failed.status, "failed");
    assert.equal(failed.error?.code, "INTERNAL_ERROR");

    // After seven days a pending proposal expires and can't be approved.
    const fourth = await propose("late");
    clock = new Date(clock.getTime() + 8 * 86_400_000);
    assert.equal((await status(fourth)).status, "expired");
    await assert.rejects(agentTools.approve(fourth, admin), /expired/);
    const after = await agentTools.proposals({ status: "pending", limit: 50 });
    assert.ok(!after.proposals.some((entry) => entry.id === fourth));
    clock = new Date();

    // Someone else's proposal is hidden from a non-admin.
    const member = caller(ids.agent);
    (member.session as { user: { role: string } }).user.role = "user";
    (member.session as { user: { id: string } }).user.id = `other-${suffix}`;
    const hidden = await agentTools.call(
      member,
      "get_proposal",
      { proposalId: first },
      "api",
    );
    assert.equal(hidden.ok, false);

    // Switching the tool on runs calls straight away again.
    await agentTools.update(name, { mode: "off" }, ids.admin);
    const reenabled = await agentTools.update(
      name,
      { enabled: true },
      ids.admin,
    );
    assert.equal(reenabled.mode, "on");
    const direct = await agentTools.call(agent, name, { note: "now" }, "mcp");
    assert.deepEqual(direct.ok && direct.result, { saved: "now" });
  } finally {
    await db
      .delete(schema.agentToolProposals)
      .where(eq(schema.agentToolProposals.tool, name));
    await db
      .delete(schema.agentToolSettings)
      .where(eq(schema.agentToolSettings.name, name));
    await db
      .delete(schema.agentToolCalls)
      .where(eq(schema.agentToolCalls.tool, name));
    await db
      .delete(schema.user)
      .where(inArray(schema.user.id, Object.values(ids)));
    await pool.end();
  }
});
