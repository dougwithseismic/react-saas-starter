import { CLIENT_IP_HEADER } from "../../lib/client-ip.js";
import type { AgentToolsOptions } from "../agent-tools/service.js";
import { summarizeBody } from "./actions.js";
import type { Audit } from "./service.js";

/**
 * Records an agent's successful write tool call in the audit log, with the
 * call's other entries (a draft form made with an overlay is in the form's
 * own history too), as a route's auditAlso is.
 */
export function auditAgentToolWrites(
  audit: Audit,
): NonNullable<AgentToolsOptions["onWrite"]> {
  return async ({
    tool,
    session,
    input,
    source,
    headers,
    also,
    approvedBy,
    organizationId,
  }) => {
    const by = {
      actorId: session.user.id,
      actorEmail: session.user.email,
      ipAddress: headers.get(CLIENT_IP_HEADER),
      userAgent: headers.get("user-agent")?.slice(0, 500) ?? null,
    };
    await audit.record({
      ...by,
      action: "agent_tool.called",
      targetType: "agent_tool",
      targetId: tool,
      targetLabel: tool,
      details: {
        source,
        input: summarizeBody(input),
        // A call that waited for approval runs as the person who asked.
        ...(approvedBy && { approvedBy }),
      },
      // The organisation a buyer's tool acted in.
      organizationId: organizationId ?? null,
    });
    for (const entry of also)
      await audit.record({
        ...by,
        action: entry.action,
        targetType: entry.targetType,
        targetId: entry.targetId,
        targetLabel: entry.targetLabel ?? null,
        details: { ...entry.details, source },
      });
  };
}
