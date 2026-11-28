import { CLIENT_IP_HEADER } from "../../lib/client-ip.js";
import type { AgentToolsOptions } from "../agent-tools/service.js";
import { summarizeBody } from "./actions.js";
import type { Audit } from "./service.js";

/** Records an agent's successful write tool call in the audit log. */
export function auditAgentToolWrites(
  audit: Audit,
): NonNullable<AgentToolsOptions["onWrite"]> {
  return async ({ tool, session, input, source, headers }) => {
    await audit.record({
      actorId: session.user.id,
      actorEmail: session.user.email,
      action: "agent_tool.called",
      targetType: "agent_tool",
      targetId: tool,
      targetLabel: tool,
      details: { source, input: summarizeBody(input) },
      ipAddress: headers.get(CLIENT_IP_HEADER),
      userAgent: headers.get("user-agent")?.slice(0, 500) ?? null,
    });
  };
}
