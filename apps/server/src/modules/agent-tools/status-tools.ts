/*
 * The status page for agents (PRD 72): read what the checks see, and draft
 * an incident or an update to one. The draft never posts by itself: the
 * tool always waits for an admin's approval, and runs as that admin once
 * approved, so what visitors read on /status is an admin's call.
 */
import {
  incidentAnchor,
  incidentIdSchema,
  incidentInputSchema,
  incidentStatuses,
  statusPagePath,
} from "@repo/contracts";
import { z } from "zod";
import type { StatusService } from "../status/service.js";
import {
  type AgentTool,
  AgentToolFailure,
  defineTool,
  noInput,
} from "./registry.js";

const { title, impact, components, message } = incidentInputSchema.shape;
const draftInputSchema = z
  .object({
    incidentId: incidentIdSchema
      .optional()
      .describe(
        "The open incident to update, from get_status; leave it out to open a new one",
      ),
    title: title
      .optional()
      .describe('A new incident\'s title, e.g. "Sign-in emails are slow"'),
    impact: impact.describe(
      "A new incident's impact; major shows as an outage",
    ),
    components: components.describe("A new incident's affected components"),
    status: z
      .enum(incidentStatuses)
      .describe(
        "investigating, identified or monitoring; resolved closes the incident",
      ),
    message: message.describe(
      "What visitors read: what's happening and what's next",
    ),
  })
  .strict();

const pageOf = (id: string) => `${statusPagePath}#${incidentAnchor(id)}`;

export function statusTools({
  status,
}: {
  status?: StatusService;
}): AgentTool[] {
  const service = () => {
    if (!status)
      throw new AgentToolFailure(
        "TOOL_ERROR",
        "The status page isn't available here",
        503,
      );
    return status;
  };
  return [
    defineTool({
      name: "get_status",
      title: "Read the status page",
      description:
        "What /status shows now: the overall line, each component's state (api, database, web, email, billing) with its 90-day uptime, open and recent incidents with their updates, and, for admins, why each check last failed. Checks run every minute; two failures in a row show a component as degraded.",
      audience: "admin",
      input: noInput,
      annotations: { readOnlyHint: true, destructiveHint: false },
      async handler() {
        const now = await service().admin();
        return {
          overall: now.overall,
          checkedAt: now.checkedAt,
          components: now.components.map(
            ({ days: _, ...component }) => component,
          ),
          checks: now.checks,
          incidents: now.incidents,
          page: statusPagePath,
          admin: "/admin/status",
        };
      },
    }),
    defineTool({
      name: "draft_incident_update",
      title: "Draft an incident update",
      description:
        "Drafts an incident for the public status page, or an update to an open one (give its incidentId from get_status). Always waits for an admin's approval: nothing shows on /status or in its feed until an admin approves, and it's posted as that admin. Write plainly for visitors: what's affected, what's known, what's next.",
      audience: "admin",
      input: draftInputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
      },
      needsApproval: true,
      async handler(input, { session, auditAlso }) {
        const by = session.user.id;
        const { incidentId, status: next, message } = input;
        if (!incidentId) {
          if (!input.title)
            throw new AgentToolFailure(
              "INVALID_INPUT",
              "title: a new incident needs a title",
              400,
            );
          if (next === "resolved")
            throw new AgentToolFailure(
              "INVALID_INPUT",
              "status: a new incident can't start resolved",
              400,
            );
          const incident = await service().open(
            {
              title: input.title,
              impact: input.impact,
              components: input.components,
              status: next,
              message,
            },
            by,
          );
          auditAlso({
            action: "status.incident_opened",
            targetType: "status_incident",
            targetId: incident.id,
            targetLabel: incident.title,
            details: { status: next, impact: incident.impact },
          });
          return { incident, page: pageOf(incident.id) };
        }
        const incident = await service().post(incidentId, next, message, by);
        auditAlso({
          action:
            next === "resolved"
              ? "status.incident_resolved"
              : "status.incident_updated",
          targetType: "status_incident",
          targetId: incident.id,
          targetLabel: incident.title,
          details: { status: next },
        });
        return { incident, page: pageOf(incident.id) };
      },
    }),
  ];
}
