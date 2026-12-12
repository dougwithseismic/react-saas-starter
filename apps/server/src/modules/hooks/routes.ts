import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  appJobListSchema,
  backgroundWorkerListSchema,
  developersOverviewSchema,
  hookReplayRequestSchema,
  hookReplayResultSchema,
  hookRunDetailSchema,
  hookRunListSchema,
  hookRunQuerySchema,
  hookTestInputSchema,
  hookTestResultSchema,
  jobRunListSchema,
  jobRunQuerySchema,
  jobRunSchema,
  outboxEventDetailSchema,
  outboxEventListSchema,
  outboxQuerySchema,
} from "@repo/contracts";
import { z } from "zod";
import type { AppEnv } from "../../lib/context.js";
import {
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import type { TaskScheduler } from "../../lib/scheduler.js";
import { requireAdmin } from "../../middleware/admin.js";
import type { Auth } from "../auth/auth.js";
import type { AppEvents } from "./service.js";

const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};
const tags = ["Admin"];
const runParams = z.object({ runId: z.string().max(200) });
const eventParams = z.object({ eventId: z.string().max(200) });
const jobParams = z.object({ job: z.string().max(100) });

/**
 * Admin → Developers (PRD 105): the hooks registered in code, their runs
 * and the guards; the jobs and their runs, and the outbox (part B) with
 * every consumer's deliveries: the delivery log (part B2).
 * Viewers read it all but payloads, errors and what a guard was given;
 * only admins retry, send a test event, replay an event or run a job.
 */
export function hookRoutes(
  auth: Auth,
  appEvents: AppEvents,
  scheduler?: Pick<TaskScheduler, "snapshot">,
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/developers/*", requireAdmin(auth));
  const full = (role: string | null | undefined) => role === "admin";
  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/developers/hooks",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "Every app event with the hooks registered for it in apps/server/src/app/index.ts (each one's timeout, last run and failures in the last 7 days), and the guards with their recent refusals",
            content: json(developersOverviewSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(await appEvents.overview(full(c.get("session").user.role)), 200),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/developers/runs",
        tags,
        security: signedIn,
        request: { query: hookRunQuerySchema },
        responses: {
          200: {
            description: "The latest hook runs, newest first",
            content: json(hookRunListSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json(await appEvents.runs(c.req.valid("query")), 200),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/developers/runs/{runId}",
        tags,
        security: signedIn,
        request: { params: runParams },
        responses: {
          200: {
            description:
              "One run with its payload and every attempt's outcome, duration and error. Viewers get no payload or errors",
            content: json(hookRunDetailSchema),
          },
          404: errorResponse("Run not found"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await appEvents.run(
            c.req.valid("param").runId,
            full(c.get("session").user.role),
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/developers/runs/{runId}/retry",
        tags,
        security: signedIn,
        request: { params: runParams },
        responses: {
          200: {
            description:
              "Runs the hook again now, in the background; the run comes back marked running",
            content: json(hookRunDetailSchema),
          },
          404: errorResponse("Run not found"),
          409: errorResponse(
            "The run succeeded, is going, its hook is gone, or it's been retried the most it allows",
          ),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(await appEvents.retry(c.req.valid("param").runId), 200),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/developers/test",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(hookTestInputSchema) },
        },
        responses: {
          201: {
            description:
              "Raises the event's sample payload as a test: each of its hooks runs once, in the background, marked as a test",
            content: json(hookTestResultSchema),
          },
          400: errorResponse("No hook runs on that event"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(await appEvents.sendTest(c.req.valid("json").event), 201),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/developers/events",
        tags,
        security: signedIn,
        request: { query: outboxQuerySchema },
        responses: {
          200: {
            description:
              "The delivery log: the latest 50 events in the outbox, newest first, heard or not, with their hook runs and webhook deliveries by status and the automation runs that reacted to them",
            content: json(outboxEventListSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json(await appEvents.outbox(c.req.valid("query")), 200),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/developers/events/{eventId}",
        tags,
        security: signedIn,
        request: { params: eventParams },
        responses: {
          200: {
            description:
              "One event with every hook run and webhook delivery it made, each with its attempts, the automation runs that reacted to it, and who Replay would send it to now. Viewers get no payload, errors or answers, and each address masked",
            content: json(outboxEventDetailSchema),
          },
          404: errorResponse("The event isn't in the outbox"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await appEvents.event(
            c.req.valid("param").eventId,
            full(c.get("session").user.role),
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/developers/events/{eventId}/replay",
        tags,
        security: signedIn,
        request: {
          params: eventParams,
          body: {
            content: json(hookReplayRequestSchema),
            required: true,
            description:
              "What the confirmation named: the hooks and the integrations' ids, from the event's `replay`",
          },
        },
        responses: {
          201: {
            description:
              "Replays the event, in the background, to a new run for each hook registered for it and a new delivery for each integration that got it the first time and still hears it (on, subscribed and done with its first delivery), marked as replays. Its first runs and deliveries stay as they were; automations don't run again",
            content: json(hookReplayResultSchema),
          },
          400: errorResponse("Nothing would get that event again"),
          404: errorResponse("The event isn't in the outbox"),
          409: errorResponse(
            "Who'd get it has changed since the confirmation, a replay of it is still waiting or retrying, it's been replayed the most it allows, or it's a form answer that's been deleted",
          ),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { reached, ...replayed } = await appEvents.replay(
          c.req.valid("param").eventId,
          c.req.valid("json"),
        );
        // Who got the data again, each integration by its host only.
        c.set("auditDetails", reached);
        return c.json(replayed, 201);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/developers/jobs",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "The scheduled jobs in apps/server/src/app/index.ts: each one's schedule in plain words, next and last run, and failures in the last 7 days",
            content: json(appJobListSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json(await appEvents.jobs.overview(), 200),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/developers/jobs/runs",
        tags,
        security: signedIn,
        request: { query: jobRunQuerySchema },
        responses: {
          200: {
            description:
              "The latest 50 job runs, newest first. Viewers get no errors or stacks",
            content: json(jobRunListSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await appEvents.jobs.runs(
            c.req.valid("query"),
            full(c.get("session").user.role),
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/developers/jobs/{job}/run",
        tags,
        security: signedIn,
        request: { params: jobParams },
        responses: {
          201: {
            description:
              "Runs the job now, once, marked manual, in the background; its schedule doesn't move. The run comes back running",
            content: json(jobRunSchema),
          },
          404: errorResponse("No job by that name on this server"),
          409: errorResponse(
            "The job is running right now, or this server is shutting down",
          ),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(await appEvents.jobs.runNow(c.req.valid("param").job), 201),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/developers/workers",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "Periodic background tasks registered on this server's task scheduler, with run counts, durations and error state. Viewers get no error strings",
            content: json(backgroundWorkerListSchema),
          },
          ...adminErrors,
        },
      }),
      (c) =>
        c.json(
          {
            workers: scheduler
              ? scheduler.snapshot(full(c.get("session").user.role))
              : [],
          },
          200,
        ),
    );
}
