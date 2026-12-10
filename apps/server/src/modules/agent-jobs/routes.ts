import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  agentJobListQuerySchema,
  agentJobListSchema,
  agentJobScheduleInputSchema,
  agentJobScheduleListSchema,
  agentJobScheduleSchema,
  agentJobScheduleUpdateSchema,
  agentJobSchema,
  agentJobTemplateInputSchema,
} from "@repo/contracts";
import { z } from "zod";
import type { AppEnv } from "../../lib/context.js";
import { privacyOf } from "../../lib/demo-privacy.js";
import {
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import { requireAdmin } from "../../middleware/admin.js";
import type { Auth } from "../auth/auth.js";
import { agentJobScheduleShown, agentJobShown } from "./privacy.js";
import type { AgentJobs } from "./service.js";

const tags = ["Agent jobs"];
const jobParams = z.object({ jobId: z.string().min(1).max(200) });
const scheduleParams = z.object({ scheduleId: z.string().min(1).max(200) });
const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};

/**
 * Admin → Agents → Jobs (PRD 152): the run log and the schedules. Viewers
 * read them masked; every change is an admin's and is audited
 * (audit/actions.ts). Agents claim and finish jobs with the MCP tools.
 */
export function agentJobRoutes(auth: Auth, agentJobs: AgentJobs) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/agent-jobs", requireAdmin(auth));
  app.use("/admin/agent-jobs/*", requireAdmin(auth));

  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/agent-jobs",
        tags,
        security: signedIn,
        request: { query: agentJobListQuerySchema },
        responses: {
          200: {
            description:
              "Jobs for your agent, newest first, a page at a time, with how many have each status",
            content: json(agentJobListSchema),
          },
          400: errorResponse("The query is not valid"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const privacy = privacyOf(c);
        const list = await agentJobs.list(c.req.valid("query"));
        return c.json(
          {
            ...list,
            jobs: list.jobs.map((job) => agentJobShown(job, privacy)),
          },
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/agent-jobs/schedules",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "The schedules that leave a job for your agent, daily or weekly at an hour in UTC",
            content: json(agentJobScheduleListSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => {
        const privacy = privacyOf(c);
        const list = await agentJobs.schedules();
        return c.json(
          {
            ...list,
            schedules: list.schedules.map((schedule) =>
              agentJobScheduleShown(schedule, privacy),
            ),
          },
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/agent-jobs/schedules",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(agentJobScheduleInputSchema) },
        },
        responses: {
          201: {
            description: "Adds a schedule",
            content: json(agentJobScheduleSchema),
          },
          400: errorResponse("The schedule is not valid"),
          409: errorResponse("There are as many schedules as there can be"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await agentJobs.createSchedule(
            c.req.valid("json"),
            c.get("session").user.id,
          ),
          201,
        ),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/agent-jobs/schedules/from-template",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(agentJobTemplateInputSchema) },
        },
        responses: {
          201: {
            description:
              "Adds a ready-made job as a schedule, on, at its default time; its name and instructions come from the server",
            content: json(agentJobScheduleSchema),
          },
          400: errorResponse("No such ready-made job"),
          409: errorResponse(
            "A schedule has that name already, or there are as many schedules as there can be",
          ),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await agentJobs.addTemplate(
            c.req.valid("json").template,
            c.get("session").user.id,
          ),
          201,
        ),
    )
    .openapi(
      createRoute({
        method: "patch",
        path: "/admin/agent-jobs/schedules/{scheduleId}",
        tags,
        security: signedIn,
        request: {
          params: scheduleParams,
          body: {
            required: true,
            content: json(agentJobScheduleUpdateSchema),
          },
        },
        responses: {
          200: {
            description:
              "Changes a schedule, or turns it on or off; a new time counts from now",
            content: json(agentJobScheduleSchema),
          },
          400: errorResponse("The change is not valid"),
          404: errorResponse("No such schedule"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await agentJobs.updateSchedule(
            c.req.valid("param").scheduleId,
            c.req.valid("json"),
            c.get("session").user.id,
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "delete",
        path: "/admin/agent-jobs/schedules/{scheduleId}",
        tags,
        security: signedIn,
        request: { params: scheduleParams },
        responses: {
          204: { description: "Deletes the schedule; its jobs stay" },
          404: errorResponse("No such schedule"),
          ...adminErrors,
        },
      }),
      async (c) => {
        await agentJobs.deleteSchedule(c.req.valid("param").scheduleId);
        return c.body(null, 204);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/agent-jobs/schedules/{scheduleId}/run",
        tags,
        security: signedIn,
        request: { params: scheduleParams },
        responses: {
          201: {
            description:
              "Leaves the schedule's job now, whether it's on or off",
            content: json(agentJobSchema),
          },
          404: errorResponse("No such schedule"),
          409: errorResponse("Its last job is still waiting or claimed"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          agentJobShown(
            await agentJobs.runSchedule(c.req.valid("param").scheduleId),
            privacyOf(c),
          ),
          201,
        ),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/agent-jobs/{jobId}",
        tags,
        security: signedIn,
        request: { params: jobParams },
        responses: {
          200: { description: "One job", content: json(agentJobSchema) },
          404: errorResponse("No such job"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          agentJobShown(
            await agentJobs.get(c.req.valid("param").jobId),
            privacyOf(c),
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/agent-jobs/{jobId}/cancel",
        tags,
        security: signedIn,
        request: { params: jobParams },
        responses: {
          200: {
            description:
              "Cancels a waiting or claimed job; an agent that has it can't finish it",
            content: json(agentJobSchema),
          },
          404: errorResponse("No such job"),
          409: errorResponse("The job has finished already"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await agentJobs.cancel(
            c.req.valid("param").jobId,
            c.get("session").user.id,
          ),
          200,
        ),
    );
}
