/*
 * Automations for people for agents (PRD 123, part A): read them with
 * their numbers, and write drafts: a new one (from a starter, or as given)
 * or changes to one that isn't on and has nobody in it. An agent never
 * turns one on, and can't change one that's on or that people are still
 * going through: an admin does both in Admin → Automations. Writes
 * go through the automations' service, so its rules hold, and like every
 * write tool they're off until an admin turns them on.
 */
import {
  flowInputSchema,
  flowStarters,
  flowTriggerLabels,
} from "@repo/contracts";
import { z } from "zod";
import type { AutomationFlows } from "../automations/flows.js";
import {
  type AgentTool,
  AgentToolFailure,
  defineTool,
  noInput,
} from "./registry.js";

const readOnly = { readOnlyHint: true, destructiveHint: false } as const;
const writes = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
} as const;

const flowId = z
  .string()
  .min(1)
  .max(100)
  .describe("The automation's id, from list_automations");

const shape = `An automation is { name, description, trigger, conditions, steps, repeat }. trigger.type is one of signed_up, subscribed, bought {product: slug|null}, plan_started {plan: "pro"|"team"|null}, plan_cancelled {plan|null}, course_enrolled {courseId|null}, course_finished {courseId|null}, event_attended, tag_added {tag}, inactive {days}. conditions (up to 5, checked when someone starts and before each step) are plan {plans: ["free"|"pro"|"team"]}, has_tag {tag}, lacks_tag {tag}, subscribed, course_unfinished {courseId|null: null is the course that set it off}. steps (up to 20, in order) each have a unique id (lower-case letters, numbers, dashes) and a type: wait {amount, unit: "hours"|"days"}, email {subject, preheader, body: Markdown, where {{first_name}} is their first name or "there"}, tag {action: "add"|"remove", tag}, access {action: "give"|"take", plan: "pro"|"team", months}, notify {subject, body} (an email to every admin). repeat lets someone go through it again each time it's set off. Tags are lower-case words joined by dashes.`;

const draftInputSchema = z
  .object({
    starter: z
      .enum(flowStarters.map((starter) => starter.id) as [string, ...string[]])
      .optional()
      .describe(
        "Make it from a starter automation instead of `automation`: welcome-pro, welcome-team, win-back or unfinished-course",
      ),
    automation: flowInputSchema
      .optional()
      .describe(`The automation to make. ${shape}`),
  })
  .strict();

const updateInputSchema = z
  .object({
    flowId,
    updatedAt: z
      .string()
      .describe(
        "The updatedAt get_automation or the last save returned; an older copy is refused with CONFLICT",
      ),
    automation: flowInputSchema.describe(
      `The whole automation as it should be saved. ${shape}`,
    ),
  })
  .strict();

export function automationTools({
  flows,
}: {
  flows?: AutomationFlows;
}): AgentTool[] {
  const service = () => {
    if (!flows)
      throw new AgentToolFailure(
        "TOOL_ERROR",
        "Automations aren't available here",
        503,
      );
    return flows;
  };
  const editor = (id: string) =>
    `/admin/automations/people/${encodeURIComponent(id)}`;
  return [
    defineTool({
      name: "list_automations",
      title: "List automations",
      description:
        "Lists the automations for people (Admin → Automations → For people): each one's id, name, status (draft, on or off), trigger, how many steps and emails it has, and how many people are in it, finished and left early. Also lists the starter automations and the choices an automation can use: plans, courses, store products and tags in use. Then read one with get_automation.",
      audience: "admin",
      input: noInput,
      annotations: readOnly,
      async handler() {
        const list = await service().list();
        return {
          automations: list.flows.map((flow) => ({
            ...flow,
            trigger: {
              ...flow.trigger,
              label: flowTriggerLabels[flow.trigger.type],
            },
            editor: editor(flow.id),
          })),
          starters: list.starters,
          options: list.options,
          email: list.email,
        };
      },
    }),
    defineTool({
      name: "get_automation",
      title: "Get an automation",
      description:
        "Reads one automation for people in full (trigger, conditions, steps) with its numbers: how many people are in it, finished and left early, and for each step how many are on it now, done, skipped and failed, and for emails how many were sent, unsubscribes and what they earned in the 7 days after. Also its latest activity, what stops it being turned on (`problem`), and whether emails can be sent now.",
      audience: "admin",
      input: z.object({ flowId }).strict(),
      annotations: readOnly,
      async handler(input) {
        const [detail, activity] = await Promise.all([
          service().detail(input.flowId),
          service().activity(input.flowId),
        ]);
        return {
          ...detail,
          activity: activity.activity.slice(0, 20),
          editor: editor(input.flowId),
        };
      },
    }),
    defineTool({
      name: "draft_automation",
      title: "Draft an automation",
      description: `Makes a new automation for people as a draft, from a starter or as given. It does nothing until an admin reads it and turns it on in Admin → Automations: an agent can't. ${shape}`,
      audience: "admin",
      input: draftInputSchema,
      annotations: writes,
      async handler(input, { session }) {
        const given = input.starter
          ? { starter: input.starter }
          : input.automation;
        if (!given || (input.starter && input.automation))
          throw new AgentToolFailure(
            "INVALID_INPUT",
            "Send either a starter or an automation",
            400,
          );
        const flow = await service().create(
          { id: session.user.id, agent: true },
          given,
        );
        return {
          automation: flow,
          editor: editor(flow.id),
          message: `Drafted "${flow.name}". Nothing happens until an admin turns it on in Admin → Automations.${flow.problem ? ` Before it can be turned on: ${flow.problem}` : ""}`,
        };
      },
    }),
    defineTool({
      name: "update_automation",
      title: "Edit an automation",
      description:
        "Saves changes to an automation for people that isn't on and has nobody in it (a draft, or one an admin turned off once everyone in it finished or was taken out), with the updatedAt get_automation or the last save returned. Send the whole automation. One that's on, or that people are still going through, is refused with CONFLICT: only an admin changes it, and only an admin turns any automation on.",
      audience: "admin",
      input: updateInputSchema,
      annotations: writes,
      async handler(input, { session }) {
        const flow = await service().update(
          { id: session.user.id, agent: true },
          input.flowId,
          input.automation,
          { baseUpdatedAt: input.updatedAt },
        );
        return {
          automation: flow,
          editor: editor(flow.id),
          message: `Saved "${flow.name}".${flow.status === "on" ? "" : " It stays as it is until an admin turns it on."}`,
        };
      },
    }),
  ];
}
